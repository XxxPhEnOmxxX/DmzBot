// What a person does with rooms on a server without server.manage (2026-12-17-10): delete the room they created, order
// rooms for themselves, hold a room's member, and cancel their own check-back. Two people, on the real server.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let admin: string, ana: string, bia: string;
let bot: { id: string };
// While this file is missing, a turn of the fake engine stays running.
const gates = mkdtempSync(join(tmpdir(), "dmz-room-gate-"));
const gate = join(gates, "finish");

const room = async (cookie: string, name: string, extra: Record<string, unknown> = {}) => {
  const made = await server.answer("POST", "/api/groups", cookie, {}, { name, memberIds: [bot.id], ...extra });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.group as { id: string; createdBy?: string };
};
const listed = async (cookie: string, ids: string[]) =>
  ((await server.answer("GET", "/api/bots", cookie)).body.groups as { id: string }[]).map((group) => group.id).filter((id) => ids.includes(id));
const remove = (cookie: string, id: string) => server.answer("DELETE", `/api/groups/${id}`, cookie);

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
  admin = server.ownerCookie();
  ana = server.cookieFor(["rooms.create"]);
  bia = server.cookieFor(["rooms.create"]);
  const made = await server.answer("POST", "/api/bots", admin, {}, { name: "Vera", visibility: "everyone" });
  bot = made.body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => {
  writeFileSync(gate, "");
  await server?.stop();
  rmSync(gates, { recursive: true, force: true });
});

describe("a room", () => {
  it("is deleted by who created it, and by nobody else without server.manage", async () => {
    const hers = await room(ana, "Ana's");
    expect((await remove(bia, hers.id)).status).toBe(403);
    expect((await remove(ana, hers.id)).status).toBe(200);
    // The creator is read from the session, whatever the body says.
    const forged = await room(bia, "Forged", { createdBy: "someone-else" });
    expect((await remove(ana, forged.id)).status).toBe(403);
    expect((await remove(bia, forged.id)).status, "the session's person is the creator").toBe(200);
    const kept = await room(bia, "Kept");
    expect((await remove(admin, kept.id)).status).toBe(200);
  });

  it("tells each person only whether it is theirs, never who made it", async () => {
    const id = (await room(ana, "Whose")).id;
    const shown = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.groups as { id: string; createdByMe?: boolean; createdBy?: string }[]).find((group) => group.id === id)!;
    const hers = await shown(ana), his = await shown(bia);
    expect([hers.createdByMe, his.createdByMe]).toEqual([true, undefined]);
    expect([hers.createdBy, his.createdBy]).toEqual([undefined, undefined]);
  });

  it("ignores a creator sent in the body when the room is made or changed", async () => {
    const id = (await room(bia, "Claimed", { createdBy: "someone-else" })).id;
    const patched = await server.answer("PATCH", `/api/groups/${id}`, ana, {}, { name: "Claimed still", createdBy: "someone-else" });
    const shown = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.groups as { id: string; createdByMe?: boolean }[]).find((group) => group.id === id)!;
    expect((await shown(bia)).createdByMe, JSON.stringify(patched.body)).toBe(true);
    expect((await shown(ana)).createdByMe).toBeUndefined();
    await server.answer("PATCH", `/api/groups/${id}`, admin, {}, { createdBy: "someone-else", createdByMe: true });
    expect((await shown(admin)).createdByMe).toBeUndefined();
    expect((await shown(bia)).createdByMe).toBe(true);
    expect((await remove(ana, id)).status).toBe(403);
  });

  it("is ordered by each person for themselves", async () => {
    const made = [(await room(ana, "One")).id, (await room(ana, "Two")).id];
    const ids = await listed(ana, made), swapped = [...ids].reverse();
    const anaStream = server.stream(ana), biaStream = server.stream(bia);
    expect(await listed(bia, ids)).toEqual(ids);
    const saved = await server.answer("PUT", "/api/groups/order", ana, {}, { groupIds: swapped });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(await listed(ana, ids)).toEqual(swapped);
    expect(await listed(bia, ids)).toEqual(ids);
    expect(await listed(admin, ids)).toEqual(ids);
    await anaStream.waitFor((e) => e.event === "groups.order");
    await server.answer("PUT", "/api/groups/order", bia, {}, { groupIds: ids });
    await biaStream.waitFor((e) => e.event === "groups.order");
    expect(biaStream.events.filter((e) => e.event === "groups.order")).toHaveLength(1);
  });

  it("holds and releases a member for who may talk in it, and not for who may only view the bot", async () => {
    const id = (await room(ana, "Held")).id;
    const hold = (cookie: string, held: boolean) => server.answer("POST", `/api/groups/${id}/holds`, cookie, {}, { botId: bot.id, held });
    expect((await hold(ana, true)).status).toBe(200);
    expect((await hold(ana, false)).status).toBe(200);
    expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, admin, {}, { everyone: "view", people: {} })).status).toBe(200);
    expect((await hold(bia, true)).status).toBe(403);
    expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
  });

  it("is not held by someone else while its member works on a person's request", async () => {
    const id = (await room(ana, "Busy")).id;
    const hold = (cookie: string) => server.answer("POST", `/api/groups/${id}/holds`, cookie, {}, { botId: bot.id, held: true });
    expect((await server.answer("POST", `/api/groups/${id}/messages`, ana, {}, { text: "@Vera count the chairs", sendId: randomUUID() })).status).toBe(202);
    await vi.waitFor(async () => {
      const groups = (await server.answer("GET", "/api/bots", ana)).body.groups as { id: string; working?: boolean; tasks?: { working?: boolean }[] }[];
      const shown = groups.find((group) => group.id === id)!;
      expect(shown.working || shown.tasks?.some((task) => task.working)).toBe(true);
    }, { timeout: 30_000 });
    const refused = await hold(bia);
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    expect((await hold(ana)).status).toBe(200);
  }, 60_000);

  it("lets a person reach the check-back's own rule", async () => {
    const res = await server.answer("POST", "/api/check-backs/none/cancel", bia, {}, {});
    expect([res.status, res.body.error]).toEqual([404, "That check-back already ran or was cancelled."]);
  });
});
