// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LiveCallState } from "../../shared/wire";
import { configureLiveMedia, liveMedia, resetLiveMedia, startLiveCall } from "@/lib/live-call-media";
import { LiveCallHost } from "./LiveCallHost";

const store = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn() }));
vi.mock("@/state/store-select", () => ({
  useStoreSelector: (select: (state: unknown) => unknown) => select(store.state),
  useStoreDispatch: () => store.dispatch,
}));
vi.mock("@/lib/call-presence", () => ({ useReportCallPresence: () => {} }));

const call = { callId: "c1", botId: "b1", threadId: "t1", client: "web", voice: "marin", startedAt: 5, status: "live" } as LiveCallState;
const bot = { id: "b1", threadId: "t1", tasks: [{ threadId: "t1" }, { threadId: "t2" }] };
const other = { id: "b2", threadId: "t9", tasks: [{ threadId: "t9" }] };

let root: Root;
let element: HTMLDivElement;
let track: { enabled: boolean; stop: ReturnType<typeof vi.fn> };
let request: ReturnType<typeof vi.fn>;
const ends = () => request.mock.calls.filter(([path]) => path === "/api/live/call/end");

const show = async (state: Record<string, unknown>) => {
  store.state = { liveCall: null, connected: true, bots: [bot, other], ...state };
  await act(async () => root.render(createElement(LiveCallHost, { key: "host" })));
};

/** A call running on this device, with the server's frame saying so. */
async function onACall() {
  const channel = { readyState: "open", onopen: null as null | (() => void), onmessage: null, send: () => {}, close: () => {} };
  const peer = {
    iceGatheringState: "complete", connectionState: "new", localDescription: { sdp: "v=0" }, ontrack: null, onconnectionstatechange: null,
    addTrack: () => {}, createDataChannel: () => channel, createOffer: async () => ({ type: "offer", sdp: "v=0" }),
    setLocalDescription: async () => {}, setRemoteDescription: async () => {}, addEventListener: () => {}, removeEventListener: () => {}, close: () => {},
  };
  configureLiveMedia({
    getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) as unknown as MediaStream,
    createPeer: () => peer as unknown as RTCPeerConnection,
    request: request as never, playRemote: () => {}, stopRemote: () => {}, iceTimeoutMs: 50,
  });
  await show({});
  await act(async () => startLiveCall({ botId: "b1", threadId: "t1" }));
  await act(async () => channel.onopen?.());
  await show({ liveCall: call });
  expect(liveMedia().phase).toBe("live");
  expect(track.stop).not.toHaveBeenCalled();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (window as { ogb?: unknown }).ogb = { speechStop: vi.fn(async () => {}) };
  resetLiveMedia();
  store.dispatch.mockReset();
  track = { enabled: true, stop: vi.fn() };
  request = vi.fn(async (path: string) => (path === "/api/live/session" ? { call: { ...call, status: "connecting" }, transport: { type: "webrtc", sdp: "answer" } } : {}));
  element = document.body.appendChild(document.createElement("div"));
  root = createRoot(element);
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  resetLiveMedia();
});

describe("a live call whose bot or conversation is gone from the screen", () => {
  it.each([
    ["the bot is gone", [other]],
    ["its conversation is gone", [{ ...bot, threadId: "t2", tasks: [{ threadId: "t2" }] }, other]],
  ])("stops the microphone and frees the line when %s, with no end frame", async (_what, bots) => {
    await onACall();
    await show({ liveCall: call, bots });
    expect(track.stop).toHaveBeenCalled();
    expect(liveMedia().phase).toBe("idle");
    expect(ends().map(([, init]) => JSON.parse(String(init.body)))).toEqual([{ callId: "c1" }]);
    expect(store.dispatch).toHaveBeenCalledWith({ type: "liveCall", call: null });
  });

  it("goes on when the person only switched to another conversation", async () => {
    await onACall();
    await show({ liveCall: call, bots: [{ ...bot, threadId: "t2" }, other] });
    expect(track.stop).not.toHaveBeenCalled();
    expect(liveMedia().phase).toBe("live");
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it("frees the line held by a call on another device, without ending it there", async () => {
    await show({ liveCall: call });
    await show({ liveCall: call, bots: [other] });
    expect(store.dispatch).toHaveBeenCalledWith({ type: "liveCall", call: null });
    expect(request).not.toHaveBeenCalled();
  });

  it("leaves alone a call reported before the bots have loaded", async () => {
    await show({ liveCall: call, bots: [] });
    await show({ liveCall: call });
    expect(store.dispatch).not.toHaveBeenCalled();
  });
});
