// Voice calls and dictation in server mode (2026-12-17-08): anyone's, in a conversation they may use and under the spend
// cap; one call per person, which nobody else hears or ends. Two people, on the real server and a stand-in GPT-Live.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { LiveCallState } from "../../shared/wire.ts";
import { LIVE_NEEDS_AZURE, LIVE_NEEDS_KEY } from "../live-call.ts";
import { LIVE_KEY_NEEDS_ENDPOINT } from "../live-config.ts";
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

// What the server sends Azure, and with which key. The server's fetch is a stub that notes where a Live call would have gone,
// so nothing leaves this machine, and a call that gets through ends at the stub's 503.
const ENDPOINT = "https://fixture.openai.azure.com";
const OTHER = "https://other.openai.azure.com";
const GATEWAY = "https://gw.azure-api.net/team-a";
const SESSIONS = `${ENDPOINT}/openai/v1/live/sessions`;
const OPENAI_SESSIONS = "https://api.openai.com/v1/live/sessions";

describe("the key of a call through Azure, on a server", () => {
  let hold: string, fetches: string, azure: IdentityServer, admin: string;
  let bot: { id: string }, chat: string;
  const prelude = (log: string) => `data:text/javascript,${encodeURIComponent(`import { appendFileSync } from "node:fs"; const real = globalThis.fetch; globalThis.fetch = async (url, init) => { if (!String(url).includes("/live/sessions")) return real(url, init); const headers = new Headers(init?.headers); appendFileSync(${JSON.stringify(log)}, JSON.stringify({ url: String(url), apiKey: headers.get("api-key"), authorization: headers.get("authorization") }) + "\\n"); return new Response("offline fixture", { status: 503 }); };`)}`;
  const boot = async (env: Record<string, string> = {}) => {
    azure = await startIdentityServer({ NODE_OPTIONS: `--import ${prelude(fetches)}`, ...env });
    admin = azure.ownerCookie();
    bot = (await azure.answer("POST", "/api/bots", admin, {}, { name: "Ada", modelSelection: { instanceId: "claude", model: "claude-fake" } })).body.bot as { id: string };
    chat = ((await azure.answer("POST", `/api/bots/${bot.id}/tasks`, admin, {}, {})).body.task as { threadId: string }).threadId;
  };
  const sent = () => (existsSync(fetches) ? readFileSync(fetches, "utf8") : "").split("\n").filter(Boolean)
    .map((line) => JSON.parse(line) as { url: string; apiKey: string | null; authorization: string | null });
  const call = (method: string, path: string, body?: unknown) => azure.answer(method, path, admin, {}, body);
  const start = () => call("POST", "/api/live/session", { botId: bot.id, threadId: chat, sdp: "v=0\r\n", client: "web" });
  const reaches = async (url: string, apiKey: string | null, authorization: string | null = null) => {
    const before = sent().length;
    expect((await start()).status).toBe(502);
    expect(sent().slice(before)).toEqual([{ url, apiKey, authorization }]);
  };
  const asksForKey = async (error: string) => {
    const before = sent().length;
    const answer = await start();
    expect([answer.status, answer.body]).toEqual([409, { error, needsKey: true }]);
    expect(sent()).toHaveLength(before);
  };
  const saveKey = async (key: string) => {
    const saved = await call("PUT", "/api/config", { live: { key } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  };
  const config = async () => (await call("GET", "/api/config")).body;
  // What is on disk, which is where the key's tie to its host lives. Reading it takes the server's restart on the same folder.
  const savedLive = async () => {
    let folder = "";
    await azure.restart((dataDir) => { folder = dataDir; });
    return JSON.parse(readFileSync(join(folder, "config.json"), "utf8")).live as Record<string, unknown>;
  };
  beforeAll(() => { hold = mkdtempSync(join(tmpdir(), "dmz-live-azure-")); fetches = join(hold, "fetches.log"); });
  afterEach(async () => { await azure?.stop(); rmSync(fetches, { force: true }); });
  afterAll(() => rmSync(hold, { recursive: true, force: true }));

  it.each([
    ["PATCH /api/live/settings", (settings: Record<string, unknown>) => call("PATCH", "/api/live/settings", settings)],
    ["PUT /api/config", (settings: Record<string, unknown>) => call("PUT", "/api/config", { live: settings })],
  ] as const)("through %s, a saved key goes only to the service and host it was saved for, and changing either asks for it again", async (_route, change) => {
    await boot();
    const changed = async (settings: Record<string, unknown>) => {
      const answer = await change(settings);
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      return answer.body.live as Record<string, unknown>;
    };
    await changed({ provider: "azure", azureEndpoint: ENDPOINT });
    await asksForKey(LIVE_NEEDS_AZURE);
    await saveKey("key-for-fixture");
    await reaches(SESSIONS, "key-for-fixture");

    // A new path or deployment on the same host keeps it.
    await changed({ azureEndpoint: `${ENDPOINT}/openai/v1`, azureDeployment: "other-dep" });
    await reaches(SESSIONS, "key-for-fixture");

    // Another host does not, and changing back does not bring it back.
    const afterMove = await changed({ azureEndpoint: OTHER });
    expect(afterMove).toMatchObject({ provider: "azure", configured: false });
    expect(afterMove).not.toHaveProperty("keySource");
    await asksForKey(LIVE_NEEDS_AZURE);
    expect(await savedLive()).toMatchObject({ key: "", keyFor: "nowhere" });
    expect(((await config()).savedKeys as { openaiLiveKey: { configured: boolean } }).openaiLiveKey.configured).toBe(false);
    await changed({ azureEndpoint: ENDPOINT });
    await asksForKey(LIVE_NEEDS_AZURE);

    // An API Management gateway stays allowed, with a key saved for it.
    await changed({ azureEndpoint: GATEWAY });
    await asksForKey(LIVE_NEEDS_AZURE);
    await saveKey("key-for-gateway");
    await reaches(`${GATEWAY}/openai/v1/live/sessions`, "key-for-gateway");

    // Switching Service: the Azure key never goes to OpenAI.
    await changed({ provider: "openai" });
    await asksForKey(LIVE_NEEDS_KEY);
    await saveKey("key-for-openai");
    await reaches(OPENAI_SESSIONS, null, "Bearer key-for-openai");

    // And an OpenAI key never goes to Azure, even to a host a key was saved for before.
    await changed({ provider: "azure" });
    await asksForKey(LIVE_NEEDS_AZURE);
    await changed({ provider: "openai" });
    await asksForKey(LIVE_NEEDS_KEY);

    // The OpenAI API key is OpenAI's, for a call through OpenAI only.
    expect((await call("PUT", "/api/config", { openai: { key: "openai-api-key" } })).status).toBe(200);
    await reaches(OPENAI_SESSIONS, null, "Bearer openai-api-key");
    await changed({ provider: "azure" });
    await asksForKey(LIVE_NEEDS_AZURE);

    const keysAt = (key: string) => [...new Set(sent().filter(({ apiKey, authorization }) => apiKey === key || authorization === `Bearer ${key}`).map(({ url }) => url))];
    expect(keysAt("key-for-fixture")).toEqual([SESSIONS]);
    expect(keysAt("key-for-gateway")).toEqual([`${GATEWAY}/openai/v1/live/sessions`]);
    expect(keysAt("key-for-openai")).toEqual([OPENAI_SESSIONS]);
    expect(keysAt("openai-api-key")).toEqual([OPENAI_SESSIONS]);
  }, 120_000);

  it("takes no keyFor from a request, and refuses a key with Azure chosen and no endpoint to tie it to", async () => {
    await boot();
    expect((await call("PATCH", "/api/live/settings", { provider: "azure" })).status).toBe(200);
    expect(await call("PUT", "/api/config", { live: { key: "too-soon" } })).toMatchObject({ status: 400, body: { error: LIVE_KEY_NEEDS_ENDPOINT } });
    expect(((await config()).savedKeys as { openaiLiveKey: { configured: boolean } }).openaiLiveKey.configured).toBe(false);
    expect((await savedLive()).key ?? "").toBe("");

    expect((await call("PUT", "/api/config", { live: { azureEndpoint: ENDPOINT } })).status).toBe(200);
    await saveKey("key-for-fixture");
    await reaches(SESSIONS, "key-for-fixture");

    // Claiming the key is for the new host changes nothing.
    expect((await call("PUT", "/api/config", { live: { azureEndpoint: OTHER, keyFor: "azure:other.openai.azure.com", key: "" } })).status).toBe(200);
    await asksForKey(LIVE_NEEDS_AZURE);
    expect((await call("PUT", "/api/config", { live: { keyFor: "azure:other.openai.azure.com" } })).status).toBe(200);
    await asksForKey(LIVE_NEEDS_AZURE);
    expect((await savedLive()).keyFor).toBe("nowhere");
    expect((await call("PATCH", "/api/live/settings", { keyFor: "azure:other.openai.azure.com" })).status).toBe(400);
  }, 90_000);

  it("a server set up in the environment: the key goes to the endpoint set beside it, until an admin changes the endpoint", async () => {
    await boot({ DMZ_LIVE_PROVIDER: "azure", DMZ_AZURE_OPENAI_LIVE_ENDPOINT: ENDPOINT, DMZ_OPENAI_LIVE_KEY: "operators-key" });
    await reaches(SESSIONS, "operators-key");
    expect((await call("PATCH", "/api/live/settings", { azureEndpoint: OTHER })).status).toBe(200);
    await asksForKey(LIVE_NEEDS_AZURE);
  }, 90_000);

  it.each([
    ["the environment", { DMZ_LIVE_PROVIDER: "azure", DMZ_AZURE_OPENAI_LIVE_ENDPOINT: ENDPOINT }, null],
    ["PUT /api/config", {}, { provider: "azure", azureEndpoint: ENDPOINT }],
  ] as const)("a provider set by %s gives way to a later PATCH /api/live/settings", async (_from, env, viaConfig) => {
    await boot({ ...env });
    if (viaConfig) expect((await call("PUT", "/api/config", { live: viaConfig })).status).toBe(200);
    expect(((await config()).live as { provider: string }).provider).toBe("azure");
    const patched = await call("PATCH", "/api/live/settings", { provider: "openai" });
    expect(patched.status).toBe(200);
    expect(patched.body.live).not.toHaveProperty("provider");
    expect((await config()).live).not.toHaveProperty("provider");
    expect((await call("PATCH", "/api/live/settings", { azureEndpoint: OTHER, provider: "azure" })).body.live).toMatchObject({ provider: "azure", azureEndpoint: OTHER });
  }, 90_000);
});
