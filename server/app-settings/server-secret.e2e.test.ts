// A key asked for through a bot in server mode (2026-12-18-07): the person who holds providers.manage and asks in their own
// private conversation gets the secure card, with no server.manage; a colleague without it, and a room, get none.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Launch = { url: string; token: string; threadId?: string };
type Answer = { status: number; body: Record<string, unknown> };

const ask = (who: string) => `add my xAI key, said ${who}`;
const SET_KEY = { action: "set", id: "keys.xaiApiKey" };

let server: IdentityServer;
let folder: string, release: string;
let owner: string, ana: string, beto: string;
let bot: { id: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-server-secret-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  ana = server.cookieFor(["providers.manage"]);
  beto = server.cookieFor([]);
  bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "setup"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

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

async function inRoom(cookie: string, text: string): Promise<Launch> {
  const room = (await server.answer("POST", "/api/groups", owner, {}, { name: `Hall ${randomUUID().slice(0, 6)}`, memberIds: [bot.id] })).body.group as { id: string; threadId: string };
  const launch = await started(() => server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text: `@Nova ${text}`, threadId: room.threadId, sendId: randomUUID() }), text);
  return { ...launch, threadId: room.threadId };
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

/** The secure cards of a conversation, as the reader of it sees them. */
const secretCards = async (cookie: string, threadId: string) => {
  const { messages } = (await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body as { messages: { kind?: string; secret?: { label?: string } }[] };
  return messages.filter((message) => message.kind === "secret").map((message) => message.secret);
};

describe("a key asked for through a bot on a server", () => {
  it("gives the secure card to a person with providers.manage, in their own conversation", async () => {
    const launch = await privately(ana, ask("ana"));
    try {
      const done = await tool(launch, SET_KEY);
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      expect(await secretCards(ana, launch.threadId!)).toEqual([expect.objectContaining({ label: "xAI API key" })]);
    } finally { await settle(launch); }
  }, 90_000);

  it("is refused to a member without providers.manage, and no card appears", async () => {
    const launch = await privately(beto, ask("beto"));
    try {
      const refused = await tool(launch, SET_KEY);
      expect([refused.status, refused.body.code]).toEqual([403, "agent_permission"]);
      expect(await secretCards(beto, launch.threadId!)).toEqual([]);
    } finally { await settle(launch); }
  }, 90_000);

  it("is refused in a room, even to a person with providers.manage, and no card appears", async () => {
    const launch = await inRoom(ana, ask("ana in the hall"));
    try {
      const refused = await tool(launch, SET_KEY);
      expect(refused.status, JSON.stringify(refused.body)).toBe(403);
      expect(await secretCards(ana, launch.threadId!)).toEqual([]);
    } finally { await settle(launch); }
  }, 90_000);
});
