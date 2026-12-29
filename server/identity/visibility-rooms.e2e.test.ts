// What a person who may use a bot is told of who else may, and what a room and a reaction keep apart, on a server.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Bot = { id: string; threadId: string };
type Group = { id: string; threadId: string };
type Reaction = { emoji: string; by: string; name?: string };
let server: IdentityServer;
let owner: string, ana: string, bia: string;
let anaKey: string, biaKey: string;
let shared: Bot, onlyThem: Bot, other: Bot;

const makeBot = async (name: string, access: unknown) => {
  const made = await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "teamwork"));
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const bot = made.body.bot as Bot;
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, access)).status).toBe(200);
  return bot;
};
const keyOf = async (email: string) => ((await server.answer("GET", "/api/team/people", owner)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  ana = server.cookieFor([]);
  bia = server.cookieFor([]);
  anaKey = await keyOf("person1@example.test");
  biaKey = await keyOf("person2@example.test");
  shared = await makeBot("Helpdesk Otter", { everyone: "chat", people: {} });
  onlyThem = await makeBot("Payroll Zebra", { everyone: "none", people: { [anaKey]: "chat", [biaKey]: "chat" } });
  other = await makeBot("Benefits Lynx", { everyone: "none", people: { [anaKey]: "chat", [biaKey]: "chat" } });
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("a bot several people may use", () => {
  it("is sent to a person without who else may use it, whichever way it is asked for", async () => {
    const task = await server.answer("POST", `/api/bots/${onlyThem.id}/tasks`, ana, {}, { title: "Ana's thread" });
    expect(task.status, JSON.stringify(task.body)).toBeLessThan(300);
    const answers = [
      ["list", await server.answer("GET", "/api/bots?messages=0", ana)],
      ["read", await server.answer("POST", `/api/bots/${onlyThem.id}/read`, ana, {}, { threadId: (task.body.task as { threadId: string }).threadId })],
      ["task", task],
    ] as const;
    for (const [route, answer] of answers) {
      expect(answer.status, `${route}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
      const bots = [answer.body.bot, ...((answer.body.bots as unknown[] | undefined) ?? [])].filter((bot) => (bot as Bot | undefined)?.id === onlyThem.id) as Record<string, unknown>[];
      expect(route === "read" || bots.length > 0, route).toBe(true);
      for (const bot of bots) expect(bot.visibility, route).toBeUndefined();
      expect(JSON.stringify(answer.body), route).not.toContain(biaKey);
    }
    // The owner, who sets who may use it, is told.
    const owned = ((await server.answer("GET", "/api/bots?messages=0", owner)).body.bots as { id: string; visibility?: { people: string[] } }[]).find((bot) => bot.id === onlyThem.id);
    expect(owned?.visibility?.people).toEqual(expect.arrayContaining([anaKey, biaKey]));
  });
});

describe("a room", () => {
  it("holds only bots that the same people may use, however it is made or changed", async () => {
    const refusal = /Bots in one room must be visible to the same people\. .+ and .+ are not/;
    const mixed = await server.answer("POST", "/api/groups", owner, {}, { name: "Mixed", memberIds: [shared.id, onlyThem.id] });
    expect(mixed.status).toBe(400);
    expect(String(mixed.body.error)).toMatch(refusal);
    const same = await server.answer("POST", "/api/groups", owner, {}, { name: "Pay", memberIds: [onlyThem.id, other.id] });
    expect(same.status, JSON.stringify(same.body)).toBe(201);
    const front = await server.answer("POST", "/api/groups", owner, {}, { name: "Front desk", memberIds: [shared.id] });
    expect(front.status).toBe(201);
    const added = await server.answer("PATCH", `/api/groups/${(front.body.group as Group).id}`, owner, {}, { memberIds: [shared.id, onlyThem.id] });
    expect(added.status).toBe(400);
    expect(String(added.body.error)).toMatch(refusal);
  });
});

describe("a reaction", () => {
  it("is each person's own: both show on the message, by whoever made it", async () => {
    const hall = (await server.answer("POST", "/api/groups", owner, {}, { name: "Reacting", memberIds: [shared.id] })).body.group as Group;
    expect((await server.answer("POST", `/api/groups/${hall.id}/messages`, owner, {}, { text: "Shall we open early?", threadId: hall.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    const messageId = ((await server.answer("GET", `/api/threads/${hall.threadId}/messages`, owner)).body.messages as { id: string }[])[0]!.id;
    const react = (who: string, emoji: string) => server.answer("POST", `/api/threads/${hall.threadId}/messages/${messageId}/reactions`, who, {}, { emoji, on: true });
    expect((await react(ana, "👍")).status).toBe(200);
    const both = await react(bia, "👍");
    expect(both.status, JSON.stringify(both.body)).toBe(200);
    const byOf = (answer: { body: Record<string, unknown> }) => (answer.body.message as { reactions: Reaction[] }).reactions.map((reaction) => [reaction.by, reaction.emoji]);
    expect(byOf(both)).toEqual([[anaKey, "👍"], [biaKey, "👍"]]);
    // Changing one's own leaves the other's as it was.
    const changed = await react(ana, "👎");
    expect(byOf(changed)).toEqual([[biaKey, "👍"], [anaKey, "👎"]]);
  });
});

describe("a room that held a restricted bot", () => {
  const listed = async (who: string) => ((await server.answer("GET", "/api/bots?messages=0", who)).body.groups as (Group & { audienceFloor?: unknown })[]);

  it("never widens because the bot left it; only an admin's reset does", async () => {
    const early = await makeBot("Payroll Heron", { everyone: "chat", people: {} });
    const desk = await makeBot("Front Wren", { everyone: "chat", people: {} });
    const made = await server.answer("POST", "/api/groups", owner, {}, { name: "Pay desk", memberIds: [early.id, desk.id] });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const hall = made.body.group as Group;
    // The bot is restricted after the room was made, then leaves it.
    expect((await server.answer("PUT", `/api/bots/${early.id}/access`, owner, {}, { everyone: "none", people: { [anaKey]: "chat" } })).status).toBe(200);
    expect((await server.answer("PATCH", `/api/groups/${hall.id}`, owner, {}, { memberIds: [desk.id] })).status).toBe(200);
    expect((await server.answer("GET", `/api/threads/${hall.threadId}/messages`, bia)).status).toBe(404);
    expect((await listed(bia)).map((group) => group.id)).not.toContain(hall.id);
    expect((await listed(ana)).map((group) => group.id)).toContain(hall.id);
    expect((await server.answer("GET", `/api/threads/${hall.threadId}/messages`, ana)).status).toBe(200);
    // Only who manages bots is told the floor.
    expect((await listed(owner)).find((group) => group.id === hall.id)?.audienceFloor).toEqual({ people: expect.arrayContaining([anaKey]) });
    expect(JSON.stringify((await listed(owner)).find((group) => group.id === hall.id)?.audienceFloor)).not.toContain(biaKey);
    expect(JSON.stringify(await listed(ana))).not.toContain("audienceFloor");
    // A member who may read the room does not widen it; the owner's reset does.
    expect((await server.answer("PATCH", `/api/groups/${hall.id}`, ana, {}, { resetAudience: true })).status).toBe(403);
    expect((await server.answer("PATCH", `/api/groups/${hall.id}`, owner, {}, { resetAudience: true })).status).toBe(200);
    expect((await server.answer("GET", `/api/threads/${hall.threadId}/messages`, bia)).status).toBe(200);
    expect((await listed(bia)).map((group) => group.id)).toContain(hall.id);
    // The reset is on the audit log, with the floor it lifted. The row is written after the response, so wait for it.
    type Row = { action?: string; target?: { id?: string }; before?: unknown; after?: { audienceFloor?: unknown } };
    let row: Row | undefined;
    await vi.waitFor(async () => {
      const log = (await server.answer("GET", "/api/admin-activity?what=visibility", owner)).body.entries as Row[];
      row = log.find((entry) => entry.action === "room.audience-reset" && entry.target?.id === hall.id);
      expect(row).toBeDefined();
    }, { timeout: 5_000 });
    expect(row).toMatchObject({ target: { id: hall.id }, before: { audienceFloor: { people: expect.arrayContaining([anaKey]) } }, after: { audienceFloor: "everyone" } });
  });
});

describe("bots with different audiences", () => {
  it("do not reach each other as teammates, nor meet in a call", async () => {
    const board = await makeBot("Board Heron", { everyone: "none", people: {} });
    const roster = async (bot: Bot) => JSON.stringify((await server.answer("GET", `/api/bots/${bot.id}/system-prompt`, owner)).body);
    // Same audience: teammates. Another: not, whichever way round, and widening the other changes nothing.
    expect(await roster(onlyThem)).toContain("Benefits Lynx");
    expect(await roster(onlyThem)).not.toContain("Board Heron");
    expect(await roster(board)).not.toContain("Payroll Zebra");
    expect((await server.answer("PUT", `/api/bots/${board.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    expect(await roster(onlyThem)).not.toContain("Board Heron");
    expect(await roster(board)).not.toContain("Payroll Zebra");

    const later = Date.now() + 86_400_000, refusal = /Bots in one room must be visible to the same people/;
    const call = (botIds: string[]) => server.answer("POST", "/api/calendar-calls", owner, {}, { name: "Comp committee", botIds, schedule: { type: "once", at: later }, durationMinutes: 10 });
    const mixed = await call([shared.id, onlyThem.id]);
    expect(mixed.status, JSON.stringify(mixed.body)).toBe(400);
    expect(String(mixed.body.error)).toMatch(refusal);
    const solo = await call([shared.id]);
    expect(solo.status, JSON.stringify(solo.body)).toBe(201);
    const moved = await server.answer("PATCH", `/api/calendar-calls/${(solo.body.call as { id: string }).id}`, owner, {}, { botIds: [shared.id, onlyThem.id] });
    expect(moved.status).toBe(400);
    expect(String(moved.body.error)).toMatch(refusal);
  });
});
