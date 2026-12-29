// An engine started ahead of a person's message with their own connected apps mounted (2026-12-18-01): their message
// runs in it while the apps stand, nobody else's conversation starts from it or sees the apps server, and an engine
// that waits with apps a person no longer has is never the one their turn runs in.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { OWN_APPS_SERVER } from "../shared/own-apps.ts";
import { startFakeComposioProject, type FakeComposioProject } from "./testing/fake-composio-project.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { engineFate, engineLaunches, engineReady, engineUp as alive } from "./testing/prestarted-engine.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const MARKER = "ANA_GIT_MARKER_7391";
const dir = mkdtempSync(join(tmpdir(), "dmz-own-apps-prestart-"));
const launchesFile = join(dir, "launches.jsonl"), readyFile = join(dir, "ready");
const launches = () => engineLaunches(launchesFile);
const closed = async () => { for (const end = Date.now() + 40_000; launches().some((launch) => alive(launch.pid)); ) { if (Date.now() > end) throw new Error("an engine stayed up"); await new Promise((resolve) => setTimeout(resolve, 250)); } };
const pause = () => new Promise((resolve) => setTimeout(resolve, 3_000));
const dumpText = () => readFileSync(server.dumpPath, "utf8");
const dumpPid = () => (JSON.parse(dumpText()) as { pid: number }).pid;
const mounted = () => Object.keys((JSON.parse(dumpText()) as { mcpConfig: { mcpServers: Record<string, unknown> } }).mcpConfig.mcpServers);
const keptLaunches = () => join(dirname(server.dumpPath), "engine-launches.json");

let server: IdentityServer;
let fake: FakeComposioProject;
let owner: string, botId: string, lastEmail = "";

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
/** The fixture names its people person1, person2... in the order cookieFor made them. */
let made = 0;
const seeded = (permissions: Parameters<IdentityServer["cookieFor"]>[0]) => { made += 1; return { cookie: server.cookieFor(permissions), email: `person${made}@example.test` }; };
/** A person with their own Gmail connected, allowed on the shared bot; `mailbox`: and their own mailbox, whose password is the marker. */
const connected = async (permissions: Parameters<IdentityServer["cookieFor"]>[0] = ["connections.own"], mailbox = false) => {
  const { cookie, email } = seeded(permissions);
  lastEmail = email;
  if (mailbox) expect((await server.answer("POST", "/api/email/accounts", cookie, {}, { address: "ana@shop.example", password: MARKER, imapHost: "8.8.8.8", smtpHost: "8.8.4.4", smtpPort: 465 })).body).toMatchObject({ ok: true });
  expect((await server.answer("POST", "/api/team/my-connections/apps/gmail/connect", cookie, {}, {})).status).toBe(200);
  fake.connect(fake.links.at(-1)!.user, "gmail");
  expect((await server.answer("PUT", `/api/team/my-connections/bots/${botId}`, cookie, {}, { allowed: true })).status).toBe(200);
  return cookie;
};
/** Starts a new conversation and waits until the engine started ahead for it is ready. */
const startedAhead = async (cookie: string) => {
  const before = launches().length;
  const threadId = await newThread(cookie);
  await expect.poll(() => launches().length, { timeout: 15_000 }).toBe(before + 1);
  const launch = launches().at(-1)!;
  await engineReady(readyFile, launch.pid, () => server.answer("GET", "/api/health"));
  return { threadId, pid: launch.pid, launch, up: alive(launch.pid) };
};

beforeAll(async () => {
  fake = await startFakeComposioProject("ak_fake_project");
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("./testing/fake-mail-hooks.mjs", import.meta.url).href}`, DMZ_TEST_MAIL_LOG: join(dir, "mail.jsonl"),
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_own-apps-prestart_0123456789abcdefAB", DMZ_TEST_PERSONAL_BOX: "1",
    DMZ_COMPOSIO_API: fake.api, DMZ_COMPOSIO_TOOLKITS_API: fake.api,
    DMZ_SESSION_IDLE_MS: "8000", DMZ_ENGINE_PRESTART: "unmetered", FAKE_CLAUDE_LAUNCHES: launchesFile, FAKE_CLAUDE_READY: readyFile, FAKE_CLAUDE_MCP_RECONNECT: join(dir, "relists.jsonl"),
  });
  owner = server.ownerCookie();
  expect((await server.answer("PATCH", "/api/config", owner, {}, { composio: { apiKey: "ak_fake_project" } })).status).toBe(200);
  const made = await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Shared", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "email"));
  botId = (made.body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 200_000);
afterAll(async () => { await server?.stop(); await fake?.close(); rmSync(dir, { recursive: true, force: true }); });

describe("an engine started ahead with their own connected apps", () => {
  it("runs their next message with the apps, and nobody else gets the engine or the apps server", async () => {
    const ana = await connected(["connections.own"], true);
    const bia = seeded(["connections.own"]).cookie;
    await say(ana, await newThread(ana), "ANA_1");
    expect(mounted()).toContain(OWN_APPS_SERVER);
    expect(mounted()).toContain("email");
    await closed();

    // Bia speaks last on the bot, with no apps of her own.
    const biasFirst = await newThread(bia);
    await say(bia, biasFirst, "BIA_1");
    expect(mounted()).not.toContain(OWN_APPS_SERVER);
    await closed();

    const first = await startedAhead(ana);
    await say(ana, first.threadId, "ANA_2");
    expect(dumpPid(), engineFate(first.launch, first.up, launches())).toBe(first.pid);
    expect(mounted()).toContain(OWN_APPS_SERVER);
    await closed();

    const second = await startedAhead(ana);
    const settled = launches().length;
    const theirs = await newThread(bia);
    await pause();
    expect(launches().length, "at most one for Bia, from her own launch and never from Ana's apps").toBeLessThanOrEqual(settled + 1);
    await say(bia, theirs, "BIA_2");
    expect(mounted()).not.toContain(OWN_APPS_SERVER);
    expect(dumpPid(), "Bia's turn did not take Ana's engine").not.toBe(second.pid);
    expect(dumpText()).not.toContain(MARKER);
    expect(existsSync(keptLaunches()) ? readFileSync(keptLaunches(), "utf8") : "").not.toContain(MARKER);
  }, 240_000);

  it("is not the engine of a turn once the person lost connections.own before the message", async () => {
    const cy = await connected(["connections.own", "bots.manage"]);
    await say(cy, await newThread(cy), "CY_1");
    expect(mounted()).toContain(OWN_APPS_SERVER);
    await closed();
    const ahead = await startedAhead(cy);
    const id = server.profileOf(cy);
    const listed = await server.answer("GET", "/api/identity/profiles", owner);
    const profile = (listed.body.profiles as { id: string; name: string; updatedAt: number }[]).find((one) => one.id === id)!;
    expect((await server.answer("PATCH", `/api/identity/profiles/${id}`, owner, {}, { name: profile.name, requiresCode: false, permissions: ["bots.manage"], updatedAt: profile.updatedAt })).status).toBe(200);
    await say(cy, ahead.threadId, "CY_2");
    expect(mounted(), "no apps without the permission").not.toContain(OWN_APPS_SERVER);
    expect(dumpPid(), "the engine mounted with the apps did not take her turn").not.toBe(ahead.pid);
  }, 240_000);

  it("is not the engine of a turn once the person took the bot away from their connections before the message", async () => {
    const dee = await connected();
    await say(dee, await newThread(dee), "DEE_1");
    expect(mounted()).toContain(OWN_APPS_SERVER);
    await closed();
    const ahead = await startedAhead(dee);
    expect((await server.answer("PUT", `/api/team/my-connections/bots/${botId}`, dee, {}, { allowed: false })).status).toBe(200);
    await say(dee, ahead.threadId, "DEE_2");
    expect(mounted(), "the bot no longer serves her connections").not.toContain(OWN_APPS_SERVER);
    expect(dumpPid()).not.toBe(ahead.pid);
  }, 240_000);

  it("is gone once the person is deactivated, with its bearers", async () => {
    const eve = await connected();
    await say(eve, await newThread(eve), "EVE_1");
    await closed();
    const ahead = await startedAhead(eve);
    expect(alive(ahead.pid)).toBe(true);
    const people = (await server.answer("GET", "/api/identity/people", owner)).body.people as { id: string; email: string }[];
    expect((await server.answer("PATCH", `/api/identity/people/${people.find((one) => one.email === lastEmail)!.id}`, owner, {}, { state: "disabled" })).status).toBe(200);
    await expect.poll(() => alive(ahead.pid), { timeout: 10_000, interval: 100 }).toBe(false);
  }, 240_000);
});
