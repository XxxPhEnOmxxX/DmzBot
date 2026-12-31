// Where a room's notices reach a person in server mode (2026-12-17-07, C-21): in the room they read, and the failure of
// work they asked for reaches them as well as the bot's owner. Nobody else's list holds either.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Room = { id: string; threadId: string };
type Entry = { kind: string; threadId: string; forPerson?: string; title: string; body: string };
/** What the failed run said: it may name the owner's provider account, so only the owner is shown it. */
const CAUSE = "owner-provider-account is overloaded";

async function roomWith(server: IdentityServer, name: string) {
  const owner = server.ownerCookie();
  const bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, visibility: "everyone" }, "credentials"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  const made = await server.answer("POST", "/api/groups", owner, {}, { name: `Hall ${name}`, memberIds: [bot.id] });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return { bot, room: made.body.group as Room };
}

const say = (server: IdentityServer, room: Room, cookie: string, text: string) =>
  server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text, threadId: room.threadId, sendId: randomUUID() });

const notices = async (server: IdentityServer, cookie: string, kind: string): Promise<Entry[]> =>
  ((await server.answer("GET", "/api/notifications", cookie)).body.notifications as Entry[]).filter((entry) => entry.kind === kind);

describe("a sign-in asked for in the middle of a room", () => {
  let server: IdentityServer;
  beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" }); }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("opens the room for the person it is for, who reads it, and is in nobody else's list", async () => {
    const owner = server.ownerCookie(), ana = server.cookieFor([]);
    const { bot, room } = await roomWith(server, "Handsy");
    expect((await server.answer("PATCH", "/api/config", owner, {}, { features: { browser: true } })).status).toBe(200);
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, owner, {}, { computer: "browser" })).status).toBe(200);
    expect((await say(server, room, owner, "take the wheel")).status).toBe(202);
    const launch = await vi.waitFor(() => {
      const dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
      const env = dump.mcpConfig.mcpServers.agents.env;
      expect(env.DMZ_THREAD_ID).toBe(room.threadId);
      return env as { DMZ_HARNESS_URL: string; DMZ_COMMS_TOKEN: string };
    }, { timeout: 30_000, interval: 50 });
    const asked = await fetch(`${launch.DMZ_HARNESS_URL}/api/internal/request-sign-in`, {
      method: "POST", headers: { authorization: `Bearer ${launch.DMZ_COMMS_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ site: "example.com", reason: "the login page wants a code" }),
    });
    expect(asked.status).toBe(201);

    const mine = await vi.waitFor(async () => {
      const found = await notices(server, owner, "sign-in");
      expect(found).toHaveLength(1);
      return found[0]!;
    }, { timeout: 15_000 });
    expect(await notices(server, ana, "sign-in")).toEqual([]);
    expect(mine.forPerson).toBeTruthy();
    expect(mine.threadId).toBe(room.threadId);
    await server.answer("POST", `/api/groups/${room.id}/interrupt`, owner, {}, { threadId: room.threadId });
  }, 90_000);
});

describe("a failure of work asked for in a room, on another person's bot", () => {
  let server: IdentityServer;
  beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "api-error", FAKE_CLAUDE_API_ERROR: CAUSE }); }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("reaches who asked as well as the owner, and nobody else", async () => {
    const owner = server.ownerCookie(), ana = server.cookieFor([]), bia = server.cookieFor([]);
    const { room } = await roomWith(server, "Nova");
    expect((await say(server, room, ana, "please draft it")).status).toBe(202);
    const theirs = await vi.waitFor(async () => {
      const found = await notices(server, owner, "incident");
      expect(found).toHaveLength(1);
      return found[0]!;
    }, { timeout: 40_000 });
    expect(theirs.body).toContain("owner-provider-account");

    const hers = await notices(server, ana, "incident");
    expect(hers).toHaveLength(1);
    expect(hers[0]!.threadId).toBe(room.threadId);
    expect(JSON.stringify(hers)).not.toContain("owner-provider-account");
    expect(await notices(server, bia, "incident")).toEqual([]);
  }, 90_000);
});

describe("work asked for in a room that stops for inactivity", () => {
  let server: IdentityServer;
  // The watchdog looks once a minute, and takes no shorter limit than that.
  beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", DMZ_TURN_STALL_MS: "60000" }); }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("tells who asked, without the cause, and nobody else", async () => {
    const owner = server.ownerCookie(), ana = server.cookieFor([]), bia = server.cookieFor([]);
    const { room } = await roomWith(server, "Vega");
    expect((await say(server, room, ana, "please draft it")).status).toBe(202);
    const hers = await vi.waitFor(async () => {
      const found = await notices(server, ana, "incident");
      expect(found).toHaveLength(1);
      return found[0]!;
    }, { timeout: 180_000, interval: 2_000 });
    expect(hers.threadId).toBe(room.threadId);
    expect(hers.forPerson).toBeTruthy();
    expect(hers.body).not.toMatch(/minute/i);
    expect(await notices(server, owner, "incident")).toHaveLength(1);
    expect(await notices(server, bia, "incident")).toEqual([]);
  }, 240_000);
});
