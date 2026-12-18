// Voice calls and dictation in server mode (2026-12-17-08): anyone's, in a conversation they may use and under the spend
// cap; one call per person, which nobody else hears or ends. Two people, on the real server and a stand-in GPT-Live.
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { LiveCallState } from "../../shared/wire.ts";
import { startFakeOpenAiLive, type FakeOpenAiLive } from "../testing/fake-openai-live.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const SDP = "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n";

let server: IdentityServer, live: FakeOpenAiLive, fish: Server;
let owner: string, ana: string, bia: string, viewer: string;
let nova: { id: string };
let anaChat: string, biaChat: string, viewerChat: string;

async function chatOf(cookie: string): Promise<string> {
  const made = await server.answer("POST", `/api/bots/${nova.id}/tasks`, cookie, {}, {});
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return (made.body.task as { threadId: string }).threadId;
}

const access = async (people: Record<string, string>, everyone = "chat") =>
  expect((await server.answer("PUT", `/api/bots/${nova.id}/access`, owner, {}, { everyone, people })).status).toBe(200);

beforeAll(async () => {
  live = await startFakeOpenAiLive();
  fish = createServer((req, res) => {
    req.resume();
    req.on("end", () => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ text: "heard by fish" })));
  });
  await new Promise<void>((ready) => fish.listen(0, "127.0.0.1", ready));
  server = await startIdentityServer({
    DMZ_OPENAI_LIVE_URL: live.url, DMZ_OPENAI_LIVE_KEY: "sk-fake-voice",
    DMZ_FISH_AUDIO_API: `http://127.0.0.1:${(fish.address() as { port: number }).port}`, DMZ_FISH_AUDIO_API_KEY: "fixture-fish-key",
  });
  owner = server.ownerCookie();
  ana = server.cookieFor([]);
  bia = server.cookieFor([]);
  viewer = server.cookieFor([]);
  const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Nova", visibility: "everyone" });
  nova = made.body.bot as { id: string };
  await access({});
  anaChat = await chatOf(ana);
  biaChat = await chatOf(bia);
  viewerChat = await chatOf(viewer);
}, 120_000);
afterAll(async () => {
  await server?.stop();
  await live?.stop();
  fish?.close();
});

async function start(cookie: string, threadId: string) {
  const before = live.sessions.length;
  const res = await server.answer("POST", "/api/live/session", cookie, {}, { botId: nova.id, threadId, sdp: SDP, client: "web" });
  return { ...res, call: res.body.call as LiveCallState | undefined, session: live.sessions[before] };
}
const current = async (cookie: string) => (await server.answer("GET", "/api/live/call", cookie)).body.call as LiveCallState | null;
const end = (cookie: string, callId: string) => server.answer("POST", "/api/live/call/end", cookie, {}, { callId });
const texts = async (cookie: string, threadId: string) => JSON.stringify((await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body);

/** The person says `said` on the call and the voice hands it to the bot. */
function speak(sessionId: string, said: string) {
  live.emit(sessionId, { type: "session.input_transcript.delta", delta: said, start_ms: 0, end_ms: 900 });
  live.emit(sessionId, { type: "session.delegation.created", offset_ms: 1_000, delegation: { id: `del_${randomUUID().slice(0, 8)}`, target: "client" } });
}

describe("a voice call on a server", () => {
  it("is any person's, one each, and nobody else hears or ends it", async () => {
    const anaStream = server.stream(ana), biaStream = server.stream(bia), ownerStream = server.stream(owner);
    const first = await start(ana, anaChat);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const second = await start(bia, biaChat);
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    await live.waitForAttach(first.session!.id);
    await live.waitForAttach(second.session!.id);

    expect((await current(ana))?.callId).toBe(first.call!.callId);
    expect((await current(bia))?.callId).toBe(second.call!.callId);
    expect(await current(owner)).toBeNull();
    expect((await end(bia, first.call!.callId)).status).toBe(404);
    expect((await end(owner, first.call!.callId)).status).toBe(404);
    expect((await current(ana))?.callId).toBe(first.call!.callId);

    speak(first.session!.id, "count the red chairs");
    speak(second.session!.id, "count the blue tables");
    await vi.waitFor(async () => {
      expect(await texts(ana, anaChat)).toContain("count the red chairs");
      expect(await texts(bia, biaChat)).toContain("count the blue tables");
    }, { timeout: 30_000 });
    expect(await texts(ana, anaChat)).not.toContain("blue tables");
    expect(await texts(bia, biaChat)).not.toContain("red chairs");

    expect((await end(ana, first.call!.callId)).status).toBe(200);
    expect(await current(ana)).toBeNull();
    expect((await current(bia))?.callId).toBe(second.call!.callId);
    expect((await end(bia, second.call!.callId)).status).toBe(200);

    const calls = (stream: typeof anaStream) => stream.events.filter((e) => e.event === "live.call").map((e) => (e.data.call as LiveCallState).callId);
    await anaStream.waitFor((e) => e.event === "live.call" && (e.data.call as LiveCallState).status === "ended");
    expect(new Set(calls(anaStream))).toEqual(new Set([first.call!.callId]));
    expect(new Set(calls(biaStream))).toEqual(new Set([second.call!.callId]));
    expect(calls(ownerStream)).toEqual([]);
  }, 90_000);

  it("is refused in someone else's conversation and to who may only view the bot", async () => {
    expect((await start(bia, anaChat)).status).toBe(404);
    await access({}, "view");
    const refused = await start(viewer, viewerChat);
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    expect(refused.session).toBeUndefined();
    await access({});
  });

  it("stops handing work on once the person may no longer use the bot", async () => {
    const call = await start(ana, anaChat);
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    await live.waitForAttach(call.session!.id);
    await access({}, "view");
    speak(call.session!.id, "shred the ledger");
    await vi.waitFor(async () => expect(await current(ana)).toBeNull(), { timeout: 20_000 });
    expect(await texts(ana, anaChat)).not.toContain("shred the ledger");
    await access({});
  }, 60_000);

  it("leaves the provider's setup and a call through Azure to who manages providers", async () => {
    expect((await server.answer("PATCH", "/api/live/settings", ana, {}, { voice: "marin" })).status).toBe(403);
    const azure = { provider: "azure", azureEndpoint: "https://fixture.openai.azure.com", azureDeployment: "live" };
    expect((await server.answer("PATCH", "/api/live/settings", owner, {}, azure)).status).toBe(200);
    const refused = await start(ana, anaChat);
    expect(refused.status).toBe(403);
    expect(String(refused.body.error)).toContain("Azure OpenAI");
    expect((await server.answer("PATCH", "/api/live/settings", owner, {}, { provider: "openai" })).status).toBe(200);
  });
});

describe("dictation on a server", () => {
  const transcribe = (cookie?: string) => server.answer("POST", "/api/tts/transcribe", cookie, { "content-type": "audio/wav" }, "RIFF");
  it("is any signed-in person's, and no stranger's", async () => {
    const heard = await transcribe(ana);
    expect(heard.status, JSON.stringify(heard.body)).toBe(200);
    expect(heard.body.text).toBe("heard by fish");
    expect((await transcribe()).status).toBe(401);
    expect((await server.answer("POST", "/api/tts/voices/add", ana, {}, {})).status).toBe(403);
  });
});

describe("voice under a reached spend cap", () => {
  it("starts no call and transcribes nothing", async () => {
    expect((await server.answer("PATCH", "/api/config", owner, {}, { budgets: { monthlyUsd: 0.000001 } })).status).toBe(200);
    // The turns the calls above asked for already spent more than this.
    await vi.waitFor(async () => {
      const heard = await server.answer("POST", "/api/tts/transcribe", ana, { "content-type": "audio/wav" }, "RIFF");
      expect(heard.status, JSON.stringify(heard.body)).toBe(409);
    }, { timeout: 30_000, interval: 200 });
    const refused = await start(ana, anaChat);
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.code).toBe("spend_cap");
    expect(refused.session).toBeUndefined();
  }, 60_000);
});
