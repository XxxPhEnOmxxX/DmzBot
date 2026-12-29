// The setup check, the app's settings and the looks, asked through a bot in server mode (2026-12-17-01): they work for a
// person with `server.manage` in their own private conversation, and nobody else learns what they say.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { redactSecretsInText } from "../../shared/redact.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Launch = { url: string; token: string; threadId?: string };
type Answer = { status: number; body: Record<string, unknown> };
type Room = { id: string; threadId: string };

const RULES = "Count in dozens, synthetic rule 7f3a.";
const SERVER_CHECK = "] Disk:";

let server: IdentityServer;
let folder: string, release: string;
let owner: string, ana: string;
let bot: { id: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-owner-tools-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  ana = server.cookieFor([]);
  bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "setup"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

/** The bearer of the turn this line starts. The fake engine holds the turn open until `settle`. */
async function started(say: () => Promise<{ status: number }>, text: string): Promise<Launch> {
  expect((await say()).status).toBeLessThan(300);
  let dump: { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await vi.waitFor(() => {
    dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
    expect(JSON.stringify(dump!.prompt)).toContain(text);
  }, { timeout: 30_000, interval: 50 });
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token } = dump!.mcpConfig.mcpServers.agents.env;
  return { url: url!, token: token! };
}

async function privately(cookie: string, text: string): Promise<Launch> {
  const { threadId } = (await server.answer("POST", `/api/bots/${bot.id}/tasks`, cookie, {}, { title: "Alone" })).body.task as { threadId: string };
  return { ...(await started(() => server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() }), text)), threadId };
}

/** The request id of the conversation's applied settings card. */
async function appliedCard(cookie: string, threadId: string): Promise<string> {
  const { messages } = (await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body as { messages: { card?: { requestId: string; appSettingRequest?: unknown } }[] };
  return messages.findLast((message) => message.card?.appSettingRequest)!.card!.requestId;
}
const undo = (cookie: string, threadId: string, requestId: string) => server.answer("POST", `/api/threads/${threadId}/undo`, cookie, {}, { requestId });
const rulesNow = async () => (await server.answer("GET", "/api/config", owner)).body.everyBotRules;

async function inRoom(cookie: string, text: string): Promise<Launch> {
  const room = (await server.answer("POST", "/api/groups", owner, {}, { name: `Hall ${randomUUID().slice(0, 6)}`, memberIds: [bot.id] })).body.group as Room;
  return started(() => server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text: `@Nova ${text}`, threadId: room.threadId, sendId: randomUUID() }), text);
}

async function tool(launch: Launch, body: Record<string, unknown>): Promise<Answer> {
  const res = await fetch(`${launch.url}/api/internal/app-settings`, { method: "POST", headers: { authorization: `Bearer ${launch.token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function settle(launch: Launch): Promise<void> {
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await tool(launch, { action: "places" })).status).toBe(401), { timeout: 30_000, interval: 50 });
  rmSync(release);
}

const DOCTOR = { action: "doctor" };
const SET = { action: "set", id: "bots.everyBotRules", value: RULES };
const GET = { action: "get", id: "bots.everyBotRules" };
const FIND = { action: "find", query: "rules for every bot" };
const THEME = { action: "theme" };

describe("a person with server.manage, in their own conversation", () => {
  let launch: Launch;
  beforeAll(async () => { launch = await privately(owner, "check the setup"); }, 60_000);
  afterAll(async () => { await settle(launch); }, 60_000);

  it("gets the setup check of the whole server", async () => {
    const report = await tool(launch, DOCTOR);
    expect(report.status, JSON.stringify(report.body)).toBe(200);
    expect(report.body.text).toContain(SERVER_CHECK);
  });

  it("changes a setting of the server", async () => {
    const changed = await tool(launch, SET);
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect((await tool(launch, GET)).body.text).toContain(RULES);
  });

  it("leaves the value out of the decision log, and names who changed it", async () => {
    await vi.waitFor(async () => {
      const { decisions } = (await server.answer("GET", "/api/decisions", owner)).body as { decisions: { summary?: string; actor?: { label?: string } }[] };
      const row = decisions.find((one) => one.summary?.startsWith("bots.everyBotRules"));
      expect(row?.summary).toBe("bots.everyBotRules");
      expect(row?.actor?.label).toBeTruthy();
      expect(JSON.stringify(decisions)).not.toContain(RULES);
    }, { timeout: 10_000 });
  });

  it("undoes it from the card", async () => {
    const done = await undo(owner, launch.threadId!, await appliedCard(owner, launch.threadId!));
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(await rulesNow() ?? "").toBe("");
  });

  // Until its card asks a yes (T10 of 2026-12-27-89), what a bot turns on by asking takes back a limit and connects nothing.
  it("connects nothing to a bot, whatever it turns on", async () => {
    // The browser of a bot at work is not changed.
    const { id: idle } = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Parada" }, "setup"))).body.bot as { id: string };
    const connections = async () => ((await server.answer("GET", "/api/bots", owner)).body.bots as { id: string; connections?: string[] }[]).find((one) => one.id === idle)!.connections;
    for (const [id, value] of [["bots.tools", { turnOff: ["images"] }], ["bots.tools", { turnOn: ["images"] }], ["bots.settings", { browser: false }], ["bots.settings", { browser: true }]] as const) {
      const changed = await tool(launch, { action: "set", id, value: { botId: idle, ...value } });
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
      expect(await connections()).toEqual(["setup"]);
    }
    for (const id of ["bots.tools", "bots.settings"]) {
      expect((await tool(launch, { action: "set", id, value: { botId: idle, connections: ["images"] } })).status).toBe(400);
    }
    expect(await connections()).toEqual(["setup"]);
  });

  it("reaches the looks", async () => {
    const themes = await tool(launch, THEME);
    expect(themes.status, JSON.stringify(themes.body)).toBe(200);
  });
});

describe("a second person, without server.manage", () => {
  let launch: Launch;
  beforeAll(async () => { launch = await privately(ana, "check my setup"); }, 60_000);
  afterAll(async () => { await settle(launch); }, 60_000);

  it("is refused the check, the values, the change and the looks", async () => {
    for (const body of [DOCTOR, GET, SET, THEME]) {
      const refused = await tool(launch, body);
      expect([body.action, refused.status, refused.body.code]).toEqual([body.action, 403, "agent_permission"]);
    }
    expect(JSON.stringify((await tool(launch, FIND)).body)).not.toContain(RULES);
  });
});

describe("a permission taken away in the middle of a turn", () => {
  it("refuses the next call and the card's Undo, and the value stays", async () => {
    const bruno = server.cookieFor(["server.manage"]);
    const launch = await privately(bruno, "change the rules");
    const changed = await tool(launch, SET);
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    const card = await appliedCard(bruno, launch.threadId!);

    const id = server.profileOf(bruno);
    const listed = await server.answer("GET", "/api/identity/profiles", owner);
    const profile = (listed.body.profiles as { id: string; name: string; updatedAt: number }[]).find((one) => one.id === id)!;
    expect((await server.answer("PATCH", `/api/identity/profiles/${id}`, owner, {}, { name: profile.name, requiresCode: false, permissions: [], updatedAt: profile.updatedAt })).status).toBe(200);

    for (const body of [DOCTOR, GET, { ...SET, value: "Changed after." }, THEME]) expect([body.action, (await tool(launch, body)).status]).toEqual([body.action, 403]);
    // Signed in again if the change ended the session: the permission is what must refuse.
    const refused = await undo(bruno, launch.threadId!, card);
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    expect(await rulesNow()).toBe(RULES);
    await settle(launch);
  }, 180_000);
});

describe("a person with server.manage, in a room others read", () => {
  let launch: Launch;
  beforeAll(async () => {
    expect((await server.answer("PUT", "/api/config", owner, {}, { everyBotRules: RULES })).status).toBe(200);
    launch = await inRoom(owner, "check the setup here");
  }, 60_000);
  afterAll(async () => { await settle(launch); }, 60_000);

  it("leaves the server's checks and every value out of the answer", async () => {
    expect((await tool(launch, DOCTOR)).body.text).not.toContain(SERVER_CHECK);
    for (const body of [GET, FIND, THEME]) expect(JSON.stringify((await tool(launch, body)).body), String(body.action)).not.toContain(RULES);
    const refused = await tool(launch, { ...SET, value: "Changed from a room." });
    expect([refused.status, refused.body.error]).toEqual([403, expect.stringContaining("private chat with this bot")]);
    expect((await tool(launch, THEME)).status).toBe(403);
  });
});

// The note a bot gets when its AI keeps failing: it offers the switch only to whoever may make it.
describe("the offer to switch models after the AI keeps failing", () => {
  let failing: IdentityServer;
  const folder = mkdtempSync(join(tmpdir(), "dmz-offer-switch-"));
  const prompts = join(folder, "prompts.jsonl");
  beforeAll(async () => { failing = await startIdentityServer({ FAKE_CLAUDE_MODE: "api-error", FAKE_CLAUDE_PROMPTS: prompts }); }, 120_000);
  afterAll(async () => { await failing?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("offers it to a person with server.manage, and not to another", async () => {
    const boss = failing.ownerCookie();
    const member = failing.cookieFor([]);
    const made = (await failing.answer("POST", "/api/bots", boss, {}, withOnly({ name: "Nova", visibility: "everyone" }, "setup"))).body.bot as { id: string };
    expect((await failing.answer("PUT", `/api/bots/${made.id}/access`, boss, {}, { everyone: "chat", people: {} })).status).toBe(200);
    for (const [cookie, said] of [[boss, "offer to switch you to another model"], [member, "say the owner of this place can switch you"]] as const) {
      const { threadId } = (await failing.answer("POST", `/api/bots/${made.id}/tasks`, cookie, {}, { title: "Alone" })).body.task as { threadId: string };
      const lines = async () => (await failing.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body.messages as { role?: string; kind?: string; text?: string; tool?: { name?: string } }[];
      const failures = async () => (await lines()).filter((line) => line.tool).length;
      const turns: string[] = [];
      // decisions.md#dmzbot-contido: a failed turn is tried once more by itself, so the next one is sent once that ended.
      const settled = () => vi.waitFor(async () => {
        const before = (await lines()).length;
        await new Promise((done) => setTimeout(done, 3_000));
        expect((await lines()).length).toBe(before);
      }, { timeout: 30_000, interval: 100 });
      writeFileSync(prompts, "");
      let began = Date.now();
      try {
        for (const [sent, text] of ["first try", "second try", "third try"].entries()) {
          began = Date.now();
          expect((await failing.answer("POST", `/api/bots/${made.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() })).status).toBeLessThan(300);
          await vi.waitFor(async () => expect(await failures()).toBeGreaterThan(sent), { timeout: 30_000, interval: 100 });
          await settled();
          turns.push(`${text}: ${Date.now() - began} ms`);
        }
        // The third try's own prompt: neither the automatic retry nor a report to DmzBot, which quote it.
        const third = readFileSync(prompts, "utf8").split("\n").filter((line) => line.includes("third try") && !/DmzBot · retry|incident report/.test(line));
        expect(third.join("\n")).toContain(said);
      } catch (error) {
        // A failure here has been seen only once, under a parallel run: say enough to explain the next one.
        const seen = await lines().then((all) => all.map((line) => `${line.role}/${line.kind}: ${line.tool?.name ?? line.text ?? ""}`.slice(0, 200)), (failed: Error) => [`unreadable: ${failed.message}`]);
        throw new Error(redactSecretsInText([(error as Error).message.slice(0, 500), `asked by: ${said}`, `turns: ${turns.join(", ") || "none finished"}; the last one started ${Date.now() - began} ms ago`,
          "conversation:", ...seen, "server output (end):", failing.output().slice(-3_000)].join("\n")), { cause: error });
      }
    }
  }, 180_000);
});
