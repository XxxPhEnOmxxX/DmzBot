// A routine that fails is told to whoever wrote it, too, on another person's bot (2026-12-17-07): the routine's name and
// never the cause, once, and nobody else's list holds it.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Entry = { kind: string; forPerson?: string; title: string; body: string };

let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "api-error", FAKE_CLAUDE_API_ERROR: "owner-provider-account is overloaded" }); }, 120_000);
afterAll(async () => { await server?.stop(); });

const notices = async (cookie: string): Promise<Entry[]> =>
  ((await server.answer("GET", "/api/notifications", cookie)).body.notifications as Entry[]).filter((entry) => entry.kind === "routine-failed");

describe("a routine that fails on another person's bot", () => {
  it("tells its author once, without the cause, and the owner as before", async () => {
    const owner = server.ownerCookie(), carla = server.cookieFor(["routines.create"]), bia = server.cookieFor([]);
    const bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Nova", visibility: "everyone" })).body.bot as { id: string };
    expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    const made = await server.answer("POST", "/api/routines", carla, {}, {
      name: "morning digest", prompt: "Read the ledger.", botId: bot.id, enabled: true,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await server.answer("POST", `/api/routines/${(made.body.routine as { id: string }).id}/run`, carla)).status).toBe(201);
    await vi.waitFor(async () => expect(await notices(owner)).toHaveLength(1), { timeout: 40_000 });

    const hers = await vi.waitFor(async () => {
      const found = await notices(carla);
      expect(found).toHaveLength(1);
      return found[0]!;
    }, { timeout: 10_000 });
    expect(hers.forPerson).toBeTruthy();
    expect(`${hers.title} ${hers.body}`).toContain("morning digest");
    expect(JSON.stringify(hers)).not.toContain("owner-provider-account");
    expect(await notices(bia)).toEqual([]);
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
});
