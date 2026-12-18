// Server mode, the bots' browser on the Chrome engine (the only one a server runs: decisions.md#agent-browser-e-14-19).
// Real server, fake Claude CLI, and a fake Chrome process (server/testing/lingering-chrome-process.ts) that records its
// pid and, like a real Chrome, outlives a server that was killed. What it proves: stopping the server closes the Chrome of
// a bot's browser, and starting again after a crash ends the Chromes the dead server left, and only those.
//
// Not carried over from the agent-browser version of this file, by design of the server (the cases that were about My
// Chrome and a configured Chrome address): server/browser/config.ts agentBrowserServerModeRefusal lists "a browser
// profile uses My Chrome" and "browserEngine.attachCdpUrl is set" as what agent-browser would be asked for and is off
// (agentBrowserOff() is true in server mode), so a server has no "person's Chrome" to leave running or to switch to.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { launchVerificationServer, verificationServerArgs, verificationServerEnvironment, type VerificationServer } from "../scripts/control-dmz.ts";
import { processAlive } from "./browser/chrome/processes.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const LINGERING = fileURLToPath(new URL("./testing/lingering-chrome-process.ts", import.meta.url));

const folders: string[] = [];
const children: ChildProcess[] = [];
const fixtures: VerificationServer[] = [];
const strangers: number[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) await waitForExit(child, { signal: "SIGKILL" });
  for (const pid of strangers.splice(0)) { try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ } }
  for (const fixture of fixtures.splice(0)) await fixture.close();
  for (const folder of folders.splice(0)) await removeTempDir(folder);
});

/** A Chrome that records the pid of each launch (not of its `--version` probe) to `pids`. */
function chromeScript(folder: string): { chrome: string; pids: () => number[] } {
  const chrome = join(folder, "chrome");
  const pids = join(folder, "pids");
  writeFileSync(chrome, `#!/bin/sh\ncase "$*" in *--remote-debugging-pipe*) echo $$ >> '${pids}';; esac\nexec '${process.execPath}' --experimental-strip-types '${LINGERING}' "$@"\n`, { mode: 0o755 });
  return { chrome, pids: () => (existsSync(pids) ? readFileSync(pids, "utf8").trim().split("\n").filter(Boolean).map(Number) : []) };
}

/** The fixture's server, stopped and started again on its folder with the fake Chrome named; `start` does it again. */
async function chromeServer() {
  const folder = mkdtempSync(join(tmpdir(), "dmz-browser-shutdown-"));
  folders.push(folder);
  mkdirSync(join(folder, "gates"), { recursive: true });
  const { chrome, pids } = chromeScript(folder);
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
  fixtures.push(fixture);
  await waitForExit(fixture.child, { signal: "SIGTERM" });
  const start = async (): Promise<ChildProcess> => {
    const env = { ...verificationServerEnvironment(process.env, fixture.info.dataDir, Number(new URL(fixture.info.url).port), { serverMode: true }), DMZ_CHROME_PATH: chrome };
    const log = openSync(fixture.info.logPath, "a", 0o600);
    const child = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: ["ignore", log, log] });
    closeSync(log);
    children.push(child);
    for (const deadline = Date.now() + 30_000; ;) {
      if (child.exitCode !== null) throw new Error(`server exited during boot; see ${fixture.info.logPath}`);
      try { if ((await fixture.api!("GET", "/api/health", undefined, { signal: AbortSignal.timeout(1000) })).status === 200) return child; } catch { /* not up yet */ }
      if (Date.now() > deadline) throw new Error(`server did not start; see ${fixture.info.logPath}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  return { folder, fixture, pids, start };
}

/** A turn of a bot that stays open (the fake engine holds its end at `finish.gate`), and the browser tool called in it:
 * the Chrome of the bot's browser is launched by that call. */
async function openBrowser(folder: string, fixture: VerificationServer) {
  const wrapper = join(folder, "held-claude.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    `const dir = ${JSON.stringify(folder)};`,
    'process.env.FAKE_CLAUDE_MODE = "slow";',
    'process.env.FAKE_CLAUDE_DUMP = dir + "/provider.json";',
    'process.env.FAKE_CLAUDE_SLOW_FINISH_GATE = dir + "/finish.gate";',
    `await import(${JSON.stringify(pathToFileURL(join(ROOT, "server/testing/fake-claude-cli.ts")).href)});`,
  ].join("\n"), { mode: 0o700 });
  expect((await fixture.api!("PATCH", "/api/instances/claude", { cli: wrapper })).status).toBe(200);
  expect((await fixture.api!("PATCH", "/api/config", { features: { browser: true } })).status).toBe(200);
  const created = await fixture.api!("POST", "/api/bots", { name: "Shutdown probe", browser: true, computer: "browser", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });
  expect(created.status).toBe(201);
  const bot = created.body.bot;
  expect((await fixture.api!("POST", `/api/bots/${bot.id}/messages`, { text: "Check the website.", threadId: bot.threadId })).status).toBe(202);
  await expect.poll(() => existsSync(join(folder, "provider.json")), { timeout: 20_000 }).toBe(true);
  const token = JSON.parse(readFileSync(join(folder, "provider.json"), "utf8")).mcpConfig.mcpServers.browser.env.DMZ_MCP_TOKEN_BROWSER;
  const called = await fixtureFetch(`${fixture.info.url}/api/internal/browser/mcp`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ method: "tools/call", params: { name: "agent_browser_screenshot", arguments: {} } }) }, null);
  expect(called.status).toBe(200);
  return bot as { id: string; threadId: string };
}

describe.skipIf(process.platform === "win32")("closing the browsers at shutdown, in server mode", () => {
  it("closes the Chrome a bot's browser runs on when the server stops", async () => {
    const { folder, fixture, pids, start } = await chromeServer();
    const server = await start();
    await openBrowser(folder, fixture);
    // The server also starts a Chrome once to read its identity, which ends by itself; the bot's is the one still running.
    await expect.poll(() => pids().filter(processAlive).length, { timeout: 20_000 }).toBeGreaterThan(0);
    const launched = pids().filter(processAlive);

    await waitForExit(server, { signal: "SIGTERM" });
    await expect.poll(() => launched.some(processAlive), { timeout: 15_000 }).toBe(false);
  }, 90_000);

  it("ends the Chromes a crashed server left when it starts again, and no other program", async () => {
    const { folder, fixture, pids, start } = await chromeServer();
    const first = await start();
    await openBrowser(folder, fixture);
    await expect.poll(() => pids().filter(processAlive).length, { timeout: 20_000 }).toBeGreaterThan(0);
    const left = pids().filter(processAlive);
    // A browser of someone else's, on a profile folder outside this server's own, started the same way.
    const other = mkdtempSync(join(tmpdir(), "dmz-someone-elses-chrome-"));
    folders.push(other);
    const stranger = spawn(join(folder, "chrome"), [`--user-data-dir=${other}`, "--remote-debugging-pipe"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], detached: true });
    stranger.unref();
    strangers.push(stranger.pid!);

    first.kill("SIGKILL");
    await waitForExit(first);
    expect(left.every(processAlive), "a killed server leaves its Chrome running").toBe(true);

    await start();
    await expect.poll(() => left.some(processAlive), { timeout: 20_000 }).toBe(false);
    expect(processAlive(stranger.pid!), "a Chrome of another program is left alone").toBe(true);
  }, 120_000);
});
