// A routine that fails is told to whoever wrote it, too, on another person's bot (2026-12-17-07): the routine's name and
// never the cause, once, and nobody else's list holds it. On their own DmzBot the author hears by their brief card alone
// (2026-12-17-16).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Entry = { kind: string; forPerson?: string; title: string; body: string };

let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "api-error", FAKE_CLAUDE_API_ERROR: "owner-provider-account is overloaded" }); }, 120_000);
afterAll(async () => { await server?.stop(); });

const notices = async (cookie: string): Promise<Entry[]> =>
  ((await server.answer("GET", "/api/notifications", cookie)).body.notifications as Entry[]).filter((entry) => entry.kind === "routine-failed");

describe("a routine that fails on another person's bot", () => {
  it("tells its author once, without the cause, and not the owner, whose chat the run is not in", async () => {
    const owner = server.ownerCookie(), carla = server.cookieFor(["routines.create"]), bia = server.cookieFor([]);
    const bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Nova", visibility: "everyone" })).body.bot as { id: string };
    expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    const made = await server.answer("POST", "/api/routines", carla, {}, {
      name: "morning digest", prompt: "Read the ledger.", botId: bot.id, enabled: true,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await server.answer("POST", `/api/routines/${(made.body.routine as { id: string }).id}/run`, carla)).status).toBe(201);
    const hers = await vi.waitFor(async () => {
      const found = await notices(carla);
      expect(found).toHaveLength(1);
      return found[0]!;
    }, { timeout: 40_000 });
    expect(await notices(owner)).toEqual([]);
    expect(hers.forPerson).toBeTruthy();
    expect(`${hers.title} ${hers.body}`).toContain("morning digest");
    expect(JSON.stringify(hers)).not.toContain("owner-provider-account");
    expect(await notices(bia)).toEqual([]);
    const today = async (cookie: string) => JSON.stringify([(await server.answer("GET", "/api/today?since=0", cookie)).body, (await server.answer("GET", "/api/needs-you", cookie)).body]);
    expect(await today(carla)).toContain("morning digest");
    for (const other of [owner, bia]) expect((await today(other)).includes("morning digest failed") || (await today(other)).includes("owner-provider-account"), "a run of someone else's").toBe(false);
  }, 120_000);

  it("tells the author of a routine whose report goes to a brief, which nobody else is told of", async () => {
    const owner = server.ownerCookie(), davi = server.cookieFor(["routines.create"]);
    const bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Lyra", visibility: "everyone" })).body.bot as { id: string };
    expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    const made = await server.answer("POST", "/api/routines", davi, {}, {
      name: "weekly numbers", prompt: "Read the ledger.", botId: bot.id, enabled: true, deliver: "brief",
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const before = (await notices(owner)).length;
    expect((await server.answer("POST", `/api/routines/${(made.body.routine as { id: string }).id}/run`, davi)).status).toBe(201);
    const his = await vi.waitFor(async () => {
      const found = await notices(davi);
      expect(found).toHaveLength(1);
      return found[0]!;
    }, { timeout: 40_000 });
    expect(`${his.title} ${his.body}`).toContain("weekly numbers");
    expect(await notices(owner)).toHaveLength(before);
  }, 120_000);

  it("tells a person once, by their card, of a brief routine that fails on their own DmzBot", async () => {
    const eva = server.cookieFor(["routines.create"]);
    const all = async () => (await server.answer("GET", "/api/notifications", eva)).body.notifications as Entry[];
    const own = ((await server.answer("GET", "/api/bots", eva)).body.bots as { id: string; threadId: string; defaultBot?: { person?: string } }[])
      .find((bot) => bot.defaultBot?.person)!;
    expect((await server.answer("POST", "/api/presence/active", eva, {}, { source: "desktop", timeZone: "UTC", language: "en" })).status).toBe(200);
    const made = await server.answer("POST", "/api/routines", eva, {}, {
      name: "morning tides", prompt: "Read the ledger.", botId: own.id, enabled: true, deliver: "brief",
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = (made.body.routine as { id: string }).id;
    expect((await server.answer("POST", `/api/routines/${id}/run`, eva)).status).toBe(201);
    type Listed = { id: string; botId: string; deliver?: string };
    const listed = async () => (await server.answer("GET", "/api/routines", eva)).body as { routines: Listed[]; runs: { routineId: string; status: string }[] };
    await vi.waitFor(async () => expect((await listed()).runs.find((run) => run.routineId === id)?.status).toBe("failed"), { timeout: 40_000 });

    // What the brief routine does every few minutes, asked for now.
    const brief = (await listed()).routines.find((one) => one.botId === own.id && one.deliver === "brief" && one.id !== id)!;
    expect((await server.answer("POST", `/api/routines/${brief.id}/run`, eva)).status).toBe(201);
    await vi.waitFor(async () => {
      const messages = (await server.answer("GET", `/api/threads/${own.threadId}/messages`, eva)).body.messages as { serverCard?: boolean; widget?: unknown }[];
      expect(JSON.stringify(messages.filter((row) => row.serverCard))).toContain("morning tides");
      // Nobody else's run, nor its words, is on their card.
      expect(JSON.stringify(messages.filter((row) => row.serverCard))).not.toMatch(/morning digest|weekly numbers/);
      expect((await all()).map((entry) => entry.kind)).toContain("brief");
    }, { timeout: 30_000, interval: 200 });
    expect((await all()).map((entry) => entry.kind)).toEqual(["brief"]);
  }, 120_000);

  it("is marked seen with the rest only for a person who may still use the bot", async () => {
    const owner = server.ownerCookie(), fabio = server.cookieFor(["routines.create"]);
    const shared = async (name: string) => {
      const bot = (await server.answer("POST", "/api/bots", owner, {}, { name, visibility: "everyone" })).body.bot as { id: string };
      expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
      return bot;
    };
    const failing = async (name: string, botId: string) => {
      const made = await server.answer("POST", "/api/routines", fabio, {}, {
        name: `${name} sweep`, prompt: `SECRET-${name}`, botId, enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 86_400_000 },
      });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const id = (made.body.routine as { id: string }).id;
      expect((await server.answer("POST", `/api/routines/${id}/run`, fabio)).status).toBe(201);
      return id;
    };
    const kept = await failing("Lobby Llama", (await shared("Lobby Llama")).id);
    const lost = await shared("Ledger Lynx");
    const gone = await failing("Ledger Lynx", lost.id);
    type Run = { routineId: string; status: string; seenAt?: number };
    // Who manages bots sees none of another person's runs, so the author reads them.
    const runOf = async (id: string) => ((await server.answer("GET", "/api/routines", fabio)).body.runs as Run[]).find((run) => run.routineId === id);
    await vi.waitFor(async () => { expect([(await runOf(kept))?.status, (await runOf(gone))?.status]).toEqual(["failed", "failed"]); }, { timeout: 40_000 });

    // The bot is taken from the person after its routine failed: the run is no longer theirs to see.
    expect((await server.answer("PUT", `/api/bots/${lost.id}/access`, owner, {}, { everyone: "none", people: {} })).status).toBe(200);
    const swept = await server.answer("POST", "/api/routine-runs/seen-all", fabio);
    expect(swept.status, JSON.stringify(swept.body)).toBe(200);
    expect((swept.body.runs as Run[]).map((run) => run.routineId)).toEqual([kept]);
    expect(JSON.stringify(swept.body)).not.toContain("SECRET-Ledger Lynx");
    expect((await runOf(kept))?.seenAt).toEqual(expect.any(Number));
    expect(await runOf(gone)).toBeUndefined();

    // Given back, the run is theirs again, still unseen, and the sweep marks it.
    expect((await server.answer("PUT", `/api/bots/${lost.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    expect((await runOf(gone))?.seenAt).toBeUndefined();
    const again = await server.answer("POST", "/api/routine-runs/seen-all", fabio);
    expect((again.body.runs as Run[]).map((run) => run.routineId)).toEqual([gone]);
    expect((await runOf(gone))?.seenAt).toEqual(expect.any(Number));
  }, 120_000);
});
