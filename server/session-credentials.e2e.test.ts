import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, verificationServerEnvironment } from "../scripts/control-dmz.ts";
import { waitForExit } from "./testing/cleanup.ts";

const jsonl = (path: string) => existsSync(path)
  ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];

async function fixture(test: (f: any) => Promise<void>) {
  // Server mode: the owner is the signed-in person, as on a company's server. The agent-browser is off there, so what a
  // turn mounts is the agents server alone.
  const session = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
  const { dataDir, url, logPath } = session.info;
  let server: ChildProcess | undefined;
  try {
    const launchesPath = join(dataDir, "launches.jsonl");
    const rpcPath = join(dataDir, "acp-rpc.jsonl");
    const acpDump = join(dataDir, "acp-dump.json");
    const release = join(dataDir, "release");
    // Every Claude turn runs until `release` exists; record what each launch mounted.
    const claude = join(dataDir, "claude.mjs");
    writeFileSync(claude, [
      "#!/usr/bin/env node",
      'import { appendFileSync, readFileSync } from "node:fs";',
      "const argv = process.argv.slice(2);",
      "const after = (flag) => { const i = argv.indexOf(flag); return i === -1 ? null : argv[i + 1] ?? null; };",
      'let servers = {}; try { servers = JSON.parse(readFileSync(after("--mcp-config"), "utf8")).mcpServers ?? {}; } catch {}',
      `if (after("--resume") || after("--session-id")) appendFileSync(${JSON.stringify(launchesPath)}, JSON.stringify({ resume: after("--resume"), servers: Object.keys(servers), token: servers.agents?.env?.DMZ_COMMS_TOKEN ?? null, control: servers.computer?.env?.DMZ_CONTROL_TOKEN ?? null }) + "\\n");`,
      `await import(${JSON.stringify(pathToFileURL(fileURLToPath(new URL("./testing/fake-claude-cli.ts", import.meta.url))).href)});`,
    ].join("\n"), { mode: 0o700 });
    // Add the ACP engine and the browser while the server is stopped.
    await waitForExit(session.child, { signal: "SIGTERM" });
    const configPath = join(dataDir, "config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    config.instances.claude.config.cli = claude;
    config.instances.opencodeGo = {
      driver: "opencodeGo", displayName: "ACP fixture",
      config: { cli: fileURLToPath(new URL("./testing/fake-acp-cli.ts", import.meta.url)) },
      environment: { FAKE_ACP_MODELS: "fixture/warm", FAKE_ACP_RPC_APPEND_FILE: rpcPath, FAKE_ACP_DUMP: acpDump },
    };
    writeFileSync(configPath, JSON.stringify(config));
    const log = openSync(logPath, "a", 0o600);
    server = spawn(process.execPath, ["--experimental-strip-types",
      fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: verificationServerEnvironment({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release }, dataDir, Number(new URL(url).port), { serverMode: true }),
      stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(url + "/api/health", { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: 20_000 }).toBe(true);

    const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
    const api = (method: string, path: string, body?: unknown) => session.api!(method, path, body);
    const turn = async (bot: any, threadId: string, text: string) => {
      writeFileSync(release, "go");
      await cli("send", "--bot", bot.id, "--task", threadId, "--text", text);
      expect((await cli("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    };
    await test({ dataDir, cli, api, turn, launches: () => jsonl(launchesPath), rpc: () => jsonl(rpcPath) });
  } finally {
    if (server) await waitForExit(server, { signal: "SIGTERM" });
    await session.close();
  }
}

it("keeps a thread's Claude process and ACP session across turns, with agents mounted, in server mode", () => fixture(async (f) => {
  const { bot } = await f.cli("new-bot", "--name", "Warm Claude");
  await f.turn(bot, bot.activeTaskId, "First question.");
  await f.turn(bot, bot.activeTaskId, "Second question.");
  const warm = f.launches();
  expect(warm.at(-1).servers).toEqual(expect.arrayContaining(["agents"]));
  await f.turn(bot, bot.activeTaskId, "Third question.");
  await f.turn(bot, bot.activeTaskId, "Fourth question.");
  expect(f.launches()).toHaveLength(warm.length);

  const { bot: acp } = await f.cli("new-bot", "--name", "Warm ACP");
  const thread = acp.activeTaskId;
  expect((await f.api("PATCH", `/api/bots/${acp.id}/tasks/${thread}`, { modelSelection: { instanceId: "opencodeGo", model: "fixture/warm" } })).status).toBe(200);
  for (const text of ["First question.", "Second question.", "Third question."]) await f.turn(acp, thread, text);
  const prompts = f.rpc().filter((call: any) => call.method === "session/prompt");
  expect(prompts).toHaveLength(3);
  const pid = prompts[0].pid;
  expect(prompts.every((call: any) => call.pid === pid)).toBe(true);
  const established = f.rpc().filter((call: any) => call.pid === pid).map((call: any) => call.method)
    .filter((method: string) => method === "session/new" || method === "session/load");
  expect(established).toEqual(["session/new"]);
}), 120_000);
