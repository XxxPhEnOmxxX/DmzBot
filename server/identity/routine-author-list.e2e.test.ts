// A routine made on a shared bot is listed for its author, and for who manages bots, who may pause or take it over;
// its runs are its author's; and the bot's tools follow the same rule (2026-12-17-46).
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-routine-list-"));
const dump = join(folder, "spawn.json");
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };
const schedule = () => ({ type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 });
type Routine = { id: string; name: string; createdBy?: string; enabled: boolean };
type Listing = { routines: Routine[]; runs: { routineId: string; routineName: string; status: string }[] };

let server: IdentityServer;
let admin: string, bia: string, carla: string, boss: string, keeper: string;
let bot: string, routine: string;

const listing = async (cookie: string) => (await server.answer("GET", "/api/routines", cookie)).body as unknown as Listing;
const make = async (cookie: string, name: string, extra: object = {}) => {
  const made = await server.answer("POST", "/api/routines", cookie, {}, { name, prompt: `${name} private words`, botId: bot, enabled: true, schedule: schedule(), ...extra });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return (made.body.routine as Routine).id;
};

async function turnOf(who: string, marker: string) {
  const threadId = ((await server.answer("POST", `/api/bots/${bot}/tasks`, who)).body.task as { threadId: string }).threadId;
  return running(marker, () => server.answer("POST", `/api/bots/${bot}/messages`, who, {}, { text: marker, threadId }),
    () => server.answer("POST", `/api/bots/${bot}/interrupt`, who, {}, { threadId }), threadId);
}
async function running(marker: string, send: () => Promise<{ status: number }>, stop: () => Promise<unknown>, threadId: string) {
  rmSync(dump, { force: true });
  expect((await send()).status).toBeLessThan(300);
  let raw = "";
  for (const until = Date.now() + 30_000; !(raw.includes(marker) && raw.includes("DMZ_COMMS_TOKEN"));) {
    if (Date.now() > until) throw new Error(`no turn carried ${marker}`);
    await new Promise((done) => setTimeout(done, 100));
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
  }
  const env = (JSON.parse(raw) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string; DMZ_THREAD_ID?: string } } } } }).mcpConfig.mcpServers.agents.env;
  const auth = { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}` }, inThread = env.DMZ_THREAD_ID ?? threadId;
  return {
    prompt: raw,
    list: async () => JSON.stringify((await server.answer("GET", `/api/internal/triggers?fromBotId=${bot}&fromThreadId=${inThread}`, undefined, auth)).body),
    ask: (request: object) => server.answer("POST", "/api/internal/trigger-requests", undefined, auth, { fromBotId: bot, fromThreadId: inThread, ...request }),
    stop,
  };
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  admin = server.ownerCookie();
  keeper = server.cookieFor(["bots.create", "routines.create"]); // owns the bot and manages no other
  bia = server.cookieFor(["routines.create"]);
  carla = server.cookieFor(["routines.create"]);
  boss = server.cookieFor(["routines.create", "bots.manage"]);
  bot = ((await server.answer("POST", "/api/bots", keeper, {}, { name: "Shared", modelSelection: MODEL })).body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${bot}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
  routine = await make(bia, "LEDGER");
}, 150_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

describe("a routine on a shared bot, on the screens", () => {
  it("is listed for its author and who manages bots, and for no colleague, the bot's owner included", async () => {
    const names = async (who: string) => (await listing(who)).routines.map((one) => one.name);
    expect([await names(bia), await names(boss), await names(carla), await names(keeper)]).toEqual([["LEDGER"], ["LEDGER"], [], []]);
    for (const who of [carla, keeper]) expect(JSON.stringify((await server.answer("GET", `/api/bots/${bot}/overview`, who)).body)).not.toContain("LEDGER");
  }, 60_000);

  it("is not changed by a colleague who kept its id, and who manages bots may still pause it", async () => {
    const renamed = await server.answer("PATCH", `/api/routines/${routine}`, keeper, {}, { name: "TAKEN" });
    expect([renamed.status, JSON.stringify(renamed.body).includes("LEDGER")]).toEqual([404, false]);
    expect((await server.answer("DELETE", `/api/routines/${routine}`, keeper)).status).toBe(404);
    expect((await server.answer("POST", `/api/routines/${routine}/run`, keeper)).status).toBe(404);
    const paused = await server.answer("PATCH", `/api/routines/${routine}`, boss, {}, { enabled: false });
    expect(paused.status, JSON.stringify(paused.body)).toBe(200);
    expect((await listing(bia)).routines).toMatchObject([{ name: "LEDGER", enabled: false }]);
  }, 60_000);

  it("keeps its runs for its author, after it is deleted too", async () => {
    const id = await make(bia, "FAILING");
    expect((await server.answer("POST", "/api/paused", admin, {}, { kind: "bot", id: bot, paused: true })).status).toBe(200);
    expect((await server.answer("POST", `/api/routines/${id}/run`, bia)).status).toBe(201);
    const runs = async (who: string) => (await listing(who)).runs.filter((run) => run.routineId === id);
    await vi.waitFor(async () => expect(await runs(bia)).toMatchObject([{ status: "failed" }]), { timeout: 40_000 });
    await server.answer("POST", "/api/paused", admin, {}, { kind: "bot", id: bot, paused: false });
    for (const who of [boss, carla, keeper]) expect(await runs(who)).toEqual([]);
    expect((await server.answer("DELETE", `/api/routines/${id}`, boss)).status).toBe(200);
    for (const who of [boss, carla, keeper]) expect(await runs(who)).toEqual([]);
    expect(await runs(bia)).toHaveLength(1);
  }, 90_000);

  it("is its author's to change and delete without editing the bot, and not once they lose the bot", async () => {
    const id = await make(bia, "OWNED");
    expect((await server.answer("PATCH", `/api/routines/${id}`, bia, {}, { name: "OWNED-RENAMED" })).status).toBe(200);
    expect((await server.answer("PATCH", `/api/routines/${id}`, carla, {}, { enabled: false })).status).toBeGreaterThanOrEqual(400);
    expect((await server.answer("PUT", `/api/bots/${bot}/access`, admin, {}, { everyone: "none", people: {} })).status).toBe(200);
    expect((await server.answer("PATCH", `/api/routines/${id}`, bia, {}, { name: "STILL-MINE" })).status).toBe(404);
    expect((await server.answer("DELETE", `/api/routines/${id}`, bia)).status).toBe(404);
    expect((await server.answer("PUT", `/api/bots/${bot}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
    expect((await server.answer("DELETE", `/api/routines/${id}`, bia)).status).toBe(200);
  }, 60_000);

  type Reporting = Routine & { resultsThreadId?: string; checkTrouble?: string };
  const found = async (who: string, id: string) => (await listing(who)).routines.find((one) => one.id === id) as Reporting | undefined;
  /** Runs it once and waits for the conversation of its first report. */
  async function reported(id: string, author: string) {
    expect((await server.answer("POST", `/api/routines/${id}/run`, author)).status).toBe(201);
    const ran = async () => ((await listing(author)).runs as (Listing["runs"][number] & { threadId?: string })[]).find((run) => run.routineId === id)?.threadId;
    await vi.waitFor(async () => expect(await ran()).toBeTruthy(), { timeout: 40_000 });
    return (await ran())!;
  }
  /** Who manages bots still sees it and pauses it, and is told no conversation and no run. */
  async function managed(id: string, when: string) {
    expect(await found(boss, id), when).toBeDefined();
    const paused = await server.answer("PATCH", `/api/routines/${id}`, boss, {}, { enabled: false });
    expect(paused.status, `${when}: ${JSON.stringify(paused.body)}`).toBe(200);
    for (const shown of [paused.body.routine as Reporting, (await found(boss, id))!]) {
      expect(shown, when).not.toHaveProperty("resultsThreadId");
      expect(shown, when).not.toHaveProperty("checkTrouble");
    }
    expect((await listing(boss)).runs.filter((run) => run.routineId === id), when).toEqual([]);
  }

  it("made on the screen, stays for who manages bots after its author writes in the report chat", async () => {
    const id = await make(keeper, "OWNERS");
    const chat = await reported(id, keeper);
    expect(await found(boss, id), "after the first report").toBeDefined();
    await server.answer("POST", `/api/bots/${bot}/interrupt`, keeper, {}, { threadId: chat });
    expect((await server.answer("POST", `/api/bots/${bot}/messages`, keeper, {}, { text: "thanks", threadId: chat })).status).toBeLessThan(300);
    await server.answer("POST", `/api/bots/${bot}/interrupt`, keeper, {}, { threadId: chat });
    await managed(id, "after the author wrote there");
  }, 120_000);

  it("made on the screen, stays for who manages bots when its author points it at a chat of their own", async () => {
    const id = await make(bia, "POINTED");
    const chat = ((await server.answer("POST", `/api/bots/${bot}/tasks`, bia)).body.task as { threadId: string }).threadId;
    const moved = await server.answer("PATCH", `/api/routines/${id}`, bia, {}, { resultsThreadId: chat });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    await managed(id, "after it reports into the author's chat");
  }, 90_000);

  it("is left out of the backup of who manages bots, which carries their own", async () => {
    const backup = async (who: string) => JSON.stringify((await server.answer("POST", "/api/teams/export", who, {}, { format: "backup" })).body);
    // A backup carries a bot only with a conversation its maker may read, so who manages bots opens one.
    expect((await server.answer("POST", `/api/bots/${bot}/tasks`, admin)).status).toBeLessThan(300);
    // Its instructions are its author's (ADR 0027); who manages bots still backs up what they see whole.
    const own = await make(admin, "ADMINOWN");
    const carried = await backup(admin);
    expect(carried).toContain("ADMINOWN");
    expect(carried).not.toContain("LEDGER");
    expect((await server.answer("DELETE", `/api/routines/${own}`, admin)).status).toBe(200);
  }, 60_000);
});

describe("a routine on a shared bot, to the bot", () => {
  it("is known in its author's conversation, where it can be changed and paused", async () => {
    const id = await make(bia, "MINE");
    const turn = await turnOf(bia, "bia asks about hers");
    expect(await turn.list()).toContain("MINE");
    expect((await turn.ask({ triggerId: id, action: "update", changes: { name: "MINE-RENAMED" } })).status).toBeLessThan(300);
    expect((await turn.ask({ triggerId: id, action: "pause" })).status).toBeLessThan(300);
    await turn.stop();
    expect((await listing(bia)).routines.find((one) => one.id === id)).toMatchObject({ name: "MINE-RENAMED", enabled: false });
  }, 90_000);

  it("does not exist in a colleague's conversation", async () => {
    const id = await make(bia, "SECRET");
    const turn = await turnOf(carla, "carla looks around");
    expect(turn.prompt).not.toContain("SECRET");
    expect(await turn.list()).not.toContain("SECRET");
    const refused = await turn.ask({ triggerId: id, action: "pause" });
    expect([refused.status, JSON.stringify(refused.body).includes("SECRET")]).toEqual([404, false]);
    await turn.stop();
    expect((await listing(bia)).routines.find((one) => one.id === id)).toMatchObject({ enabled: true });
  }, 90_000);

  it("is known in the private chat of who manages bots", async () => {
    const turn = await turnOf(boss, "boss looks around");
    expect(await turn.list()).toContain("LEDGER");
    await turn.stop();
  }, 90_000);

  it("is left out of a room, which keeps its own", async () => {
    const room = (await server.answer("POST", "/api/groups", admin, {}, { name: "Hall", memberIds: [bot] })).body.group as { id: string; threadId: string };
    await make(admin, "HALL-DIGEST", { target: "room-goal", groupId: room.id });
    const turn = await running("admin asks in the hall", () => server.answer("POST", `/api/groups/${room.id}/messages`, admin, {}, { text: `@Shared admin asks in the hall`, threadId: room.threadId, sendId: crypto.randomUUID() }),
      () => server.answer("POST", `/api/groups/${room.id}/interrupt`, admin, {}, { threadId: room.threadId }), room.threadId);
    const seen = await turn.list();
    await turn.stop();
    expect(seen).toContain("HALL-DIGEST");
    expect(seen).not.toContain("LEDGER");
    expect((await listing(carla)).routines.map((one) => one.name)).not.toContain("LEDGER");
  }, 90_000);

  it("does not stop a colleague from making one with the same words", async () => {
    await make(bia, "DIGEST");
    const turn = await turnOf(carla, "carla wants a digest");
    const made = await turn.ask({ action: "create", kind: "schedule", routine: {
      name: "DIGEST", instructions: "DIGEST private words", runOn: "computer", durationMinutes: 30, schedule: { type: "interval", everyMinutes: 60 },
    } });
    await turn.stop();
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  }, 90_000);
});
