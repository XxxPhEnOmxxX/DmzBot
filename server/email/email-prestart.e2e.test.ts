// An engine started ahead of a person's message (2026-12-16-20) with their own mailbox mounted (2026-12-17-35): their
// message still runs in it, and nobody else's conversation starts from it.
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { engineFate, engineReady, engineUp } from "../testing/prestarted-engine.ts";

const dir = mkdtempSync(join(tmpdir(), "dmz-mail-prestart-"));
const launchesFile = join(dir, "launches.jsonl"), probeLog = join(dir, "probes.log");
type Launch = { pid: number; argv: string[] };
const launches = (): Launch[] => (existsSync(launchesFile) ? readFileSync(launchesFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Launch) : [])
  .filter((launch) => launch.argv.includes("--input-format"));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const closed = async () => { for (const end = Date.now() + 40_000; launches().some((launch) => alive(launch.pid)); ) { if (Date.now() > end) throw new Error("an engine stayed up"); await new Promise((resolve) => setTimeout(resolve, 250)); } };
const pause = () => new Promise((resolve) => setTimeout(resolve, 3_000));
// A made-up password for Ana's mailbox: nothing the server writes to disk or hands to Bia's engine may carry it.
const MARKER = "ANA_GIT_MARKER_7391";
const dumpText = () => readFileSync(server.dumpPath, "utf8");
const dumpPid = () => (JSON.parse(dumpText()) as { pid: number }).pid;
const keptLaunches = () => join(dirname(server.dumpPath), "engine-launches.json");
const mounted = () => Object.keys((JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, unknown> } }).mcpConfig.mcpServers);

let server: IdentityServer;
let ana: string, bia: string, botId: string;

const newThread = async (cookie: string) => ((await server.answer("POST", `/api/bots/${botId}/tasks`, cookie, {}, {})).body.task as { threadId: string }).threadId;
const say = async (cookie: string, threadId: string, text: string) => {
  expect((await server.answer("POST", `/api/bots/${botId}/messages`, cookie, {}, { text, threadId })).status).toBeLessThan(300);
  for (const end = Date.now() + 30_000; ; await new Promise((resolve) => setTimeout(resolve, 200))) {
    const messages = (await server.answer("GET", `/api/threads/${threadId}/messages?limit=50`, cookie)).body.messages as { role: string; text?: string; turnSucceeded?: boolean }[];
    const at = messages.findIndex((message) => message.role === "user" && message.text === text);
    if (at >= 0 && messages.slice(at).some((message) => message.role === "bot" && message.turnSucceeded === true)) return;
    if (Date.now() > end) throw new Error(`no answer to ${text}`);
  }
};

beforeAll(async () => {
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("../testing/fake-mail-hooks.mjs", import.meta.url).href}`, DMZ_TEST_MAIL_LOG: join(dir, "mail.jsonl"),
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_mail-prestart_0123456789abcdefAB", DMZ_TEST_PERSONAL_BOX: "1",
    DMZ_SESSION_IDLE_MS: "8000", DMZ_ENGINE_PRESTART: "unmetered", FAKE_CLAUDE_LAUNCHES: launchesFile, FAKE_CLAUDE_PROBE_LOG: probeLog, FAKE_CLAUDE_MCP_RECONNECT: join(dir, "relists.jsonl"), FAKE_CLAUDE_STARTUP_MS: "800",
  });
  const owner = server.ownerCookie();
  ana = server.cookieFor(["connections.own"]);
  bia = server.cookieFor(["connections.own"]);
  const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Shared", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  botId = (made.body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  expect((await server.answer("POST", "/api/email/accounts", ana, {}, { address: "ana@shop.example", password: MARKER, imapHost: "8.8.8.8", smtpHost: "8.8.4.4", smtpPort: 465 })).body).toMatchObject({ ok: true });
  expect((await server.answer("PUT", `/api/team/my-connections/bots/${botId}`, ana, {}, { allowed: true })).status).toBe(200);
  await say(ana, await newThread(ana), "ANA_1");
  expect(mounted()).toContain("email");
  await closed();
}, 200_000);
afterAll(async () => { await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

describe("an engine started ahead with their own mailbox", () => {
  it("is kept per person: Bia's turn never replaces Ana's launch, and her engine is never Bia's", async () => {
    // Bia speaks last on the bot before Ana opens a new conversation: the bot's last turn is hers, without a mailbox.
    const biasFirst = await newThread(bia);
    await say(bia, biasFirst, "BIA_1");
    expect(mounted()).not.toContain("email");
    await closed();

    const before = launches().length;
    const fresh = await newThread(ana);
    await expect.poll(() => launches().length, { timeout: 15_000 }).toBe(before + 1);
    const ahead = launches().at(-1)!, prestarted = ahead.pid;
    await engineReady(probeLog, prestarted);
    const up = engineUp(prestarted);
    await say(ana, fresh, "ANA_2");
    const perf = (await server.answer("GET", "/api/diagnostics/performance", server.ownerCookie())).body as { text?: string } | string;
    const lines = String(typeof perf === "string" ? perf : perf.text ?? JSON.stringify(perf)).split("\n").filter((line) => line.includes(fresh));
    if (process.env.PRESTART_MEASURE_FILE) appendFileSync(process.env.PRESTART_MEASURE_FILE, `${JSON.stringify({ lines, body: lines.length ? undefined : JSON.stringify(perf).slice(0, 600) })}\n`);
    expect(launches(), engineFate(ahead, up, launches())).toHaveLength(before + 1);
    expect(dumpPid(), "her message ran in the engine started ahead for her").toBe(prestarted);
    expect(mounted()).toContain("email");
    expect(existsSync(keptLaunches())).toBe(true);
    expect(readFileSync(keptLaunches(), "utf8"), "no secret in the kept launches").not.toContain(MARKER);

    await closed();
    const another = launches().length;
    const second = await newThread(ana);
    await expect.poll(() => launches().length, { timeout: 15_000 }).toBe(another + 1);
    const anasEngines = new Set(launches().slice(before).map((launch) => launch.pid));
    await pause();

    // Bia's new conversation has no mailbox to start from, and Ana's waiting engine is not hers to take.
    const settled = launches().length;
    const theirs = await newThread(bia);
    await pause();
    expect(launches().length, "at most one for Bia, from her own launch and never from Ana's").toBeLessThanOrEqual(settled + 1);
    await say(bia, theirs, "BIA_2");
    expect(mounted()).not.toContain("email");
    expect(anasEngines.has(dumpPid()), "Bia's turn ran in an engine started for Ana").toBe(false);
    expect(dumpText(), "nothing of Ana's secret in Bia's engine").not.toContain(MARKER);
    expect(readFileSync(keptLaunches(), "utf8")).not.toContain(MARKER);

    // Ana's waiting engine was left alone.
    await say(ana, second, "ANA_3");
    expect(mounted()).toContain("email");
  }, 180_000);
});
