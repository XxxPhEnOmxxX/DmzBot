// What a reaction does to a bot's answer, on a server: a 👍 reaches the bot as a reply in that person's name, a 👎 is only
// noted, and neither shows up as another person's.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Line = { id: string; role: string; kind: string; text?: string; reaction?: string; replyToId?: string; sender?: { name?: string } };
let server: IdentityServer;
let owner: string, ana: string, bia: string;

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  ana = server.cookieFor([]);
  bia = server.cookieFor([]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("a reaction to a bot's answer", () => {
  it("is sent as that person's reply when it is a 👍, and only noted when it is a 👎", async () => {
    const bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Helpdesk Otter", visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } })).body.bot as { id: string };
    expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    const made = await server.answer("POST", "/api/groups", owner, {}, { name: "Front desk", memberIds: [bot.id] });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const hall = made.body.group as { id: string; threadId: string };
    const lines = async () => (await server.answer("GET", `/api/threads/${hall.threadId}/messages`, owner)).body.messages as Line[];
    expect((await server.answer("POST", `/api/groups/${hall.id}/messages`, owner, {}, { text: "Shall we open the desk early?", threadId: hall.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    const answer = await vi.waitFor(async () => {
      const found = (await lines()).findLast((line) => line.role === "bot" && line.kind === "text" && line.text);
      expect(found).toBeTruthy();
      return found!;
    }, { timeout: 40_000 });
    await vi.waitFor(async () => expect((await server.answer("GET", "/api/bots?messages=0", owner)).body.bots as { id: string; busy?: boolean }[]).not.toContainEqual(expect.objectContaining({ id: bot.id, busy: true })), { timeout: 40_000 });
    const react = (who: string, emoji: string) => server.answer("POST", `/api/threads/${hall.threadId}/messages/${answer.id}/reactions`, who, {}, { emoji, on: true });

    const liked = await react(ana, "👍");
    expect(liked.status, JSON.stringify(liked.body)).toBe(200);
    expect(liked.body.delivery).toBe("started");
    const noted = await react(ana, "👎");
    expect(noted.body.delivery).toBe("noted");
    const replies = await vi.waitFor(async () => {
      const found = (await lines()).filter((line) => line.reaction && line.replyToId === answer.id);
      expect(found).toHaveLength(1);
      return found;
    }, { timeout: 40_000 });
    expect(replies.map((line) => [line.reaction, line.sender?.name])).toEqual([["👍", "Person1"]]);
    // Another person's 👍 is their own reply, in their name.
    await vi.waitFor(async () => expect((await server.answer("GET", "/api/bots?messages=0", owner)).body.bots as { id: string; busy?: boolean }[]).not.toContainEqual(expect.objectContaining({ id: bot.id, busy: true })), { timeout: 40_000 });
    expect((await react(bia, "👍")).body.delivery).toBe("started");
    await vi.waitFor(async () => {
      const found = (await lines()).filter((line) => line.reaction && line.replyToId === answer.id);
      expect(found.map((line) => [line.reaction, line.sender?.name])).toEqual([["👍", "Person1"], ["👍", "Person2"]]);
    }, { timeout: 40_000 });
  }, 150_000);
});
