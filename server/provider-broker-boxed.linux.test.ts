// The provider by broker, end to end on a boxed server (2026-12-14-27, criteria 1 to 3): a declared engine runs, its
// process holds a turn's broker token and never the key, and a key removed or saved again holds from the next turn.
// Criterion 4 is provider-refused.linux.test.ts's; criterion 5, bot-box-mandatory.e2e.test.ts's.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, verificationServerEnvironment } from "../scripts/control-dmz.ts";
import { detectBox } from "./bot-box/detect.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

const FAKE_ACP = fileURLToPath(new URL("./testing/fake-acp-cli.ts", import.meta.url));

// A real box, as the other *.linux suites: CI's "bot box" job runs it, and the shards, with no bubblewrap, skip it.
const detection = detectBox({ env: process.env });
const available = detection.box === "bwrap" && detection.tools !== null;

it.skipIf(!available)("runs a declared engine in the sandbox on a broker token, and holds a removed key at the next turn", async () => {
  const fixture = await launchVerificationServer(process.env);
  const { dataDir, url, logPath } = fixture.info;
  let restarted: ChildProcess | undefined;
  const scratch = mkdtempSync(join(tmpdir(), "dmz-boxed-"));
  // Written by the bot's process where it may write: its own folder, under the data folder.
  const dumps = () => (readdirSync(dataDir, { recursive: true }) as string[]).filter((path) => path.endsWith("bot-process.json")).map((path) => join(dataDir, path));
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(url + path, {
      method, headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
    }, fixture.auth!);
    return { status: response.status, body: await response.json() as any };
  };
  const api = async (method: string, path: string, body?: unknown) => {
    const answered = await call(method, path, body);
    expect(answered.status, `${method} ${path}: ${JSON.stringify(answered.body)}`).toBeLessThan(300);
    return answered.body;
  };
  const control = (...args: string[]) => runControlDmz([...args], { env: fixture.auth!.env }) as Promise<any>;
  const say = async (botId: string, threadId: string) => {
    expect((await control("send", "--bot", botId, "--task", threadId, "--text", "Say hello.")).success).toBe(true);
    await control("wait", "--bot", botId, "--task", threadId, "--timeout", "30");
    return JSON.stringify((await api("GET", `/api/threads/${threadId}/messages?limit=50`)).messages);
  };
  try {
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const configPath = `${dataDir}/config.json`;
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    config.instances.declared = { driver: "customAcp", displayName: "Declared", environment: { FAKE_ACP_MODELS: "fake-model", FAKE_ACP_DUMP: "bot-process.json" }, config: { cli: FAKE_ACP, fullAuto: false } };
    writeFileSync(configPath, JSON.stringify(config));
    const env: NodeJS.ProcessEnv = verificationServerEnvironment({}, dataDir, Number(new URL(url).port));
    delete env.DMZ_BOT_BOX;
    // The fixture's PATH may hold only this Node's folder, with no bubblewrap in it.
    env.PATH = [env.PATH, dirname(detection.tools!.bwrap)].join(delimiter);
    // The launcher puts the temporary folder inside the data folder, which the sandbox hides: a program's own files go beside it.
    env.TMPDIR = scratch;
    const log = openSync(logPath, "a", 0o600);
    restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: fileURLToPath(new URL("..", import.meta.url)), env, stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: 40_000 }).toBe(true);
    expect((await api("GET", "/api/config")).botSandbox.state, "this test needs a machine whose sandbox starts").toBe("on");

    await api("PUT", "/api/instances/declared/declaration", { keyEnv: "ACME_API_KEY", header: "authorization", baseUrlEnv: "ACME_BASE_URL", baseUrl: "https://models.example.com/v1" });
    await api("PUT", "/api/instances/declared/credential", { secret: "planted-secret-key" });
    const bot = (await control("new-bot", "--name", "Boxed")).bot;
    const thread = bot.activeTaskId ?? bot.threadId;
    await api("PATCH", `/api/bots/${bot.id}/tasks/${thread}`, { modelSelection: { instanceId: "declared", model: "fake-model" }, updateBotDefault: true });
    expect(await say(bot.id, thread)).toContain("hello from fake acp");

    expect(dumps()).toHaveLength(1);
    const seen = JSON.parse(readFileSync(dumps()[0]!, "utf8")) as { argv: string[]; env: Record<string, string> };
    expect(JSON.stringify(seen), "the key never reaches the bot's process").not.toContain("planted-secret-key");
    expect(seen.env.ACME_API_KEY, "what it holds is the broker's token").toMatch(/\S{16,}/);
    expect(new URL(seen.env.ACME_BASE_URL!).hostname, "and it talks to the broker").toBe("127.0.0.1");

    await api("DELETE", "/api/instances/declared/credential");
    for (const path of dumps()) rmSync(path);
    const refused = await say(bot.id, thread);
    expect(refused).toContain("Declared has no key saved.");
    const replies = (said: string) => said.split("hello from fake acp").length - 1;
    expect(dumps(), "no program was started").toEqual([]);

    await api("PUT", "/api/instances/declared/credential", { secret: "second-secret-key" });
    const answered = await say(bot.id, thread);
    expect(replies(answered), "with no restart").toBeGreaterThan(replies(refused));
  } finally {
    if (restarted) await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
    // A program started to probe the engine runs where the server does, and writes its relative dump there.
    rmSync(fileURLToPath(new URL("../bot-process.json", import.meta.url)), { force: true });
  }
}, 180_000);
