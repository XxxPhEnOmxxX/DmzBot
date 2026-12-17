// A call whose bot, or whose conversation, is deleted while it runs still reaches its person as ended (2026-12-16-23),
// and reaches nobody else.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startFakeOpenAiLive, type FakeOpenAiLive } from "../testing/fake-openai-live.ts";
import { startIdentityServer, type EventStreamReader, type IdentityServer } from "../testing/identity-server.ts";

const SDP = "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n";
const posixOnly = describe.skipIf(process.platform === "win32");

let live: FakeOpenAiLive;
let server: IdentityServer;
let admin: string, ana: string, bia: string;

beforeAll(async () => {
  if (process.platform === "win32") return;
  live = await startFakeOpenAiLive();
  server = await startIdentityServer({ DMZ_OPENAI_LIVE_URL: live.url, DMZ_OPENAI_LIVE_KEY: "sk-fake-e2e" });
  admin = server.ownerCookie();
  ana = server.cookieFor([]);
  bia = server.cookieFor([]);
}, 120_000);
afterAll(async () => { await server?.stop(); await live?.stop(); });

async function sharedBot(): Promise<string> {
  const made = await server.answer("POST", "/api/bots", admin, {}, {});
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  const id = (made.body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${id}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
  return id;
}

async function chat(botId: string, cookie: string): Promise<string> {
  const made = await server.answer("POST", `/api/bots/${botId}/tasks`, cookie, {}, {});
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return (made.body.task as { threadId: string }).threadId;
}

const framesOf = (stream: EventStreamReader, callId: string) =>
  stream.events.filter(({ event, data }) => event === "live.call" && (data.call as { callId?: string } | null)?.callId === callId)
    .map(({ data }) => (data.call as { status: string }).status);
const ofCall = (callId: string, status: string) => ({ event, data }: { event: string; data: Record<string, unknown> }) => {
  const call = data.call as { callId?: string; status?: string } | null | undefined;
  return event === "live.call" && call?.callId === callId && call.status === status;
};

/** Ana on a call with a shared bot in a conversation of her own, Bia's window open beside it. */
async function onACall() {
  const botId = await sharedBot();
  const threadId = await chat(botId, ana);
  const mine = server.stream(ana), theirs = server.stream(bia);
  const started = await server.answer("POST", "/api/live/session", ana, {}, { botId, threadId, sdp: SDP, client: "web" });
  expect(started.status, JSON.stringify(started.body)).toBe(201);
  const { callId } = started.body.call as { callId: string };
  await mine.waitFor(ofCall(callId, "live"), 20_000);
  return { botId, threadId, callId, mine, theirs };
}

posixOnly("a live call whose target is deleted during it, in server mode", () => {
  it.each([
    ["the bot", (botId: string) => server.answer("DELETE", `/api/bots/${botId}`, admin)],
    ["the conversation", (botId: string, threadId: string) => server.answer("DELETE", `/api/bots/${botId}/tasks/${threadId}`, ana)],
  ] as const)("tells its person it ended when %s is deleted, and tells nobody else", async (_what, remove) => {
    const { botId, threadId, callId, mine, theirs } = await onACall();
    expect((await remove(botId, threadId)).status).toBeLessThan(300);
    const ended = await mine.waitFor(ofCall(callId, "ended"), 20_000);
    expect(ended.data.call).toMatchObject({ endReason: "deleted" });
    expect(framesOf(theirs, callId)).toEqual([]);
    expect((await server.answer("GET", "/api/live/call", ana)).body).toEqual({ call: null });
    mine.close();
    theirs.close();
  }, 60_000);
});
