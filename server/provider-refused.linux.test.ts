// A refused AI is visible (2026-12-14-27): listed with the reason and not to be chosen, told once when its key is lost,
// recorded for the routine that met it, and answered by the bot's backup.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, verificationServerEnvironment } from "../scripts/control-dmz.ts";
import { detectBox } from "./bot-box/detect.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

const FAKE_ACP = fileURLToPath(new URL("./testing/fake-acp-cli.ts", import.meta.url));
const TOOL_KEY = "provider-refused-fixture-capability";
const FAKE_CODEX = fileURLToPath(new URL("./testing/fake-codex-app-server.ts", import.meta.url));
const FAKE_CLAUDE = fileURLToPath(new URL("./testing/fake-claude-cli.ts", import.meta.url));

// A real box, as the other *.linux suites: CI's "bot box" job runs it, and the shards, with no bubblewrap, skip it.
const detection = detectBox({ env: process.env });
const available = detection.box === "bwrap" && detection.tools !== null;

it.skipIf(!available)("lists a refused AI with its reason, tells a lost key once, records the routine and lets the backup answer", async () => {
  const fixture = await launchVerificationServer(process.env);
  const { dataDir, url, logPath } = fixture.info;
  let restarted: ChildProcess | undefined;
  const scratch = mkdtempSync(join(tmpdir(), "dmz-boxed-"));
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
  const notices = async () => ((await api("GET", "/api/inbox")).rows as unknown[]).filter((row) => JSON.stringify(row).includes("has no key saved"));
  const listed = async (id: string) => ((await api("GET", "/api/instances")).instances as any[]).find((one) => one.instanceId === id);
  try {
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const configPath = `${dataDir}/config.json`;
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    config.instances.signInOnly = { driver: "claudeAgent", displayName: "Sign-in only", config: { cli: FAKE_CLAUDE } };
    config.instances.declared = { driver: "customAcp", displayName: "Declared", environment: { FAKE_ACP_MODELS: "fake-model" }, config: { cli: FAKE_ACP, fullAuto: false } };
    config.instances.backup = { driver: "customAcp", displayName: "Backup", environment: { FAKE_ACP_MODELS: "fake-model" }, config: { cli: FAKE_ACP, fullAuto: false } };
    config.instances.coder = { driver: "codex", displayName: "Coder", config: { cli: FAKE_CODEX } };
    writeFileSync(configPath, JSON.stringify(config));
    const env: NodeJS.ProcessEnv = verificationServerEnvironment({}, dataDir, Number(new URL(url).port));
    delete env.DMZ_BOT_BOX;
    // The fixture's PATH may hold only this Node's folder, with no bubblewrap in it.
    env.PATH = [env.PATH, dirname(detection.tools!.bwrap)].join(delimiter);
    // The launcher puts the temporary folder inside the data folder, which the sandbox hides: a program's own files go beside it.
    env.TMPDIR = scratch;
    env.DMZ_TEST_INTERNAL_CAPABILITY_KEY = TOOL_KEY;
    const log = openSync(logPath, "a", 0o600);
    restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: fileURLToPath(new URL("..", import.meta.url)), env, stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: 40_000 }).toBe(true);
    expect((await api("GET", "/api/config")).botSandbox.state, "this test needs a machine whose sandbox starts").toBe("on");

    const refused = await listed("signInOnly");
    expect(refused.snapshot).toMatchObject({ state: "unavailable", reasonCode: { code: "provider-login", params: { engineName: "Sign-in only" } } });
    expect(JSON.stringify(refused.snapshot)).not.toContain(dataDir);
    const made = (await control("new-bot", "--name", "Chooser")).bot;
    const thread = made.activeTaskId ?? made.threadId;
    const chosen = await call("PATCH", `/api/bots/${made.id}/tasks/${thread}`, { modelSelection: { instanceId: "signInOnly", model: "claude-opus-5-5" } });
    expect([chosen.status, chosen.body.errorKey]).toEqual([409, "serverError.providers.login"]);
    const signIn = await call("POST", "/api/instances/signInOnly/auth/start", {});
    expect([signIn.status, signIn.body.code], "a sign-in only its program renews is off here").toEqual([404, "server_mode"]);

    // And the agent's tool that opens a thread on an AI of its choice.
    const minted = await (await fetch(`${url}/api/testing/internal-capability`, { method: "POST", headers: { "content-type": "application/json", "x-dmzbot-test-capability": TOOL_KEY }, body: JSON.stringify({ botId: made.id, threadId: thread }) })).json() as { token: string };
    const opened = await fetch(`${url}/api/internal/threads`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${minted.token}` },
      body: JSON.stringify({ title: "On it", message: "go", modelSelection: { instanceId: "signInOnly", model: "claude-opus-5-5" } }) });
    expect([opened.ok, await opened.text()]).toEqual([false, expect.stringContaining("can't run here")]);

    await api("PUT", "/api/instances/declared/declaration", { keyEnv: "FIXTURE_API_KEY", header: "authorization", baseUrlEnv: "FIXTURE_BASE_URL", baseUrl: "https://models.example.com/v1" });
    expect(await notices(), "setting up is no news").toHaveLength(0);
    expect((await listed("declared")).snapshot.reasonCode.code).toBe("provider-no-key");
    await api("PUT", "/api/instances/declared/credential", { secret: "planted-secret" });
    await api("PATCH", `/api/bots/${made.id}/tasks/${thread}`, { modelSelection: { instanceId: "declared", model: "fake-model" }, updateBotDefault: true });
    await api("DELETE", "/api/instances/declared/credential");
    expect(await notices()).toHaveLength(1);
    for (let turn = 0; turn < 2; turn++) {
      const said = await say(made.id, thread);
      expect(said).toContain("Declared has no key saved.");
      expect(said, "a refused AI is not a signed-out one").not.toContain("signed out");
    }
    expect(await notices(), "two turns tell nothing again").toHaveLength(1);
    expect(JSON.stringify(await notices())).not.toContain("planted-secret");

    const { routine } = await api("POST", "/api/routines", { name: "Nightly check", prompt: "Check.", botId: made.id, schedule: { type: "once", at: Date.now() + 3_600_000 } });
    await api("POST", `/api/routines/${routine.id}/run`, {});
    await expect.poll(async () => (await api("GET", `/api/automations/${routine.id}/activity`)).events, { timeout: 30_000 })
      .toContainEqual(expect.objectContaining({ type: "provider-refused", reason: "no-key", needsAttention: true }));

    await api("PUT", "/api/instances/backup/declaration", { keyEnv: "BACKUP_API_KEY", header: "authorization", baseUrlEnv: "BACKUP_BASE_URL", baseUrl: "https://backup.example.com/v1" });
    await api("PUT", "/api/instances/backup/credential", { secret: "backup-secret" });
    await api("POST", "/api/instances/backup/refresh-models", {});
    await api("PATCH", `/api/bots/${made.id}`, { fallback: [{ instanceId: "backup", model: "agent-default" }] });
    expect(await say(made.id, thread)).toContain("hello from fake acp");
    expect(await notices()).toHaveLength(2);

    // In a room the bot's backup answers too, and the room says it did.
    const { group } = await api("POST", "/api/groups", { name: "Launch", memberIds: [made.id] });
    await api("POST", `/api/groups/${group.id}/messages`, { text: "@Chooser say hello", threadId: group.threadId });
    const room = async () => JSON.stringify((await api("GET", `/api/threads/${group.threadId}/messages?limit=50`)).messages);
    await expect.poll(room, { timeout: 30_000 }).toContain("hello from fake acp");
    expect(await room()).toContain("Declared can't run now, so Backup is answering");

    // A turn whose program carries the turn's bearers in the sandbox starts: the server minted them.
    await api("PUT", "/api/instances/coder/declaration", { keyEnv: "DMZBOT_CODEX_API_KEY", header: "authorization", baseUrlEnv: "CODER_BASE_URL", baseUrl: "https://coder.example.com/v1", models: ["coder-model"] });
    await api("PUT", "/api/instances/coder/credential", { secret: "coder-secret" });
    const worker = (await control("new-bot", "--name", "Worker")).bot;
    const workThread = worker.activeTaskId ?? worker.threadId;
    await api("PATCH", `/api/bots/${worker.id}/tasks/${workThread}`, { modelSelection: { instanceId: "coder", model: "coder-model" }, updateBotDefault: true });
    const worked = await say(worker.id, workThread);
    expect(worked).toContain("done from fake codex");
    expect(worked).not.toContain("would have held a credential");
  } finally {
    if (restarted) await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 180_000);
