// What a person who may use a bot is told of who else may, and what a room and a reaction keep apart, on a server.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string };
type Group = { id: string; threadId: string };
type Reaction = { emoji: string; by: string; name?: string };
let server: IdentityServer;
let owner: string, ana: string, bia: string;
let anaKey: string, biaKey: string;
let shared: Bot, onlyThem: Bot, other: Bot;

const makeBot = async (name: string, access: unknown) => {
  const made = await server.answer("POST", "/api/bots", owner, {}, { name, visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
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
