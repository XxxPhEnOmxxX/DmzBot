// A voice call per person in server mode (2026-12-17-08): two at once share nothing, and one ending, being signed out or
// shutting down is its own. Also who may hold a relayed call there.
import { describe, expect, it, vi } from "vitest";

import { fishLiveCallRefusal, geminiLiveCallRefusal, elevenLabsLiveCallRefusal, azureLiveCallRefusal, LIVE_AZURE_REFUSAL } from "./live-access.ts";
import { LiveCallController, type LiveCallDeps, type LiveSocket } from "./live-call-controller.ts";
import type { RequestAuth } from "./request-auth.ts";

const person = (id: string) => ({ kind: "session", session: { id } }) as unknown as RequestAuth;
const ana = person("s-ana"), bia = person("s-bia");

function setup() {
  let made = 0;
  const frames: Array<[string, string]> = [];
  const sockets: LiveSocket[] = [];
  const controller = new LiveCallController({
    store: { onChange: () => () => undefined },
    send: vi.fn(), respond: vi.fn(), queued: () => false, activity: () => "idle",
    broadcast: (frame, owner) => frames.push([owner, frame.call!.threadId]),
    callOwner: (auth) => (auth.kind === "session" ? auth.session.id : ""),
    settings: () => ({ key: "k", endpoint: { provider: "openai", apiBase: "https://api.openai.com/v1", model: "gpt-live-1" }, voice: "sol", readTypedReplies: true, idleMinutes: 5 }),
    azureRefusal: () => null, fishRefusal: () => null, geminiRefusal: () => null, elevenlabsRefusal: () => null,
    createSession: async () => ({ sessionId: `sess_${++made}`, sdp: "answer" }),
    openSocket: () => { const socket: LiveSocket = { readyState: 0, send: () => undefined, close: () => undefined, onopen: null, onmessage: null, onclose: null, onerror: null }; sockets.push(socket); return socket; },
    attachUrl: (id) => id,
    speakable: () => [],
    log: () => undefined,
  } as LiveCallDeps);
  const start = (auth: RequestAuth, threadId: string) => controller.start({ auth, botId: "bot1", botName: "Ada", threadId, client: "web", sdp: "offer" });
  return { controller, frames, sockets, start };
}

describe("a call per person", () => {
  it("tells each frame to its own person and keeps another's session out of reach", async () => {
    const t = setup();
    await t.start(ana, "t-ana");
    await t.start(bia, "t-bia");
    expect(new Set(t.frames.map(([owner, thread]) => `${owner} ${thread}`))).toEqual(new Set(["s-ana t-ana", "s-bia t-bia"]));
    expect(t.controller.anothersSession("sess_1", bia)).toBe(true);
    expect(t.controller.anothersSession("sess_1", ana)).toBe(false);
    await expect(t.start(ana, "t-ana-2")).rejects.toMatchObject({ call: { threadId: "t-ana" } });
  });

  it("ends only the signed-out person's call, and every call at shutdown", async () => {
    const t = setup();
    await t.start(ana, "t-ana");
    await t.start(bia, "t-bia");
    expect(t.controller.sessionRevoked("s-ana")?.threadId).toBe("t-ana");
    expect(t.controller.current(ana)).toBeNull();
    expect(t.controller.current(bia)?.threadId).toBe("t-bia");
    await t.controller.shutdown();
    expect(t.controller.current(bia)).toBeNull();
  });
});

describe("who may hold a call in server mode", () => {
  const member = { kind: "session", session: { id: "s" }, scopes: ["client"], principal: { permissions: new Set() } } as unknown as RequestAuth;
  const place = { othersOnLoopback: true };
  it("is anyone on a relayed provider, and only who manages providers on Azure or a custom endpoint", () => {
    expect([fishLiveCallRefusal(member, place), geminiLiveCallRefusal(member, place), elevenLabsLiveCallRefusal(member, place)]).toEqual([null, null, null]);
    expect(azureLiveCallRefusal(member, place)).toBe(LIVE_AZURE_REFUSAL);
  });
});
