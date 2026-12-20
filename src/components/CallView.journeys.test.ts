// @vitest-environment happy-dom
// The call button and the Live bar in a browser, with and without a page that may record.
import { createElement, useReducer, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppState, Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ mayRecord: false }));
vi.mock("@/lib/listening", async (original) => ({ ...await original<typeof import("@/lib/listening")>(), browserCanRecord: () => fixture.mayRecord }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

const stored = new Map<string, string>();
const storage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
};
vi.stubGlobal("localStorage", storage);

const { CallButton } = await import("./CallView");
const { LiveCallBar } = await import("./LiveCallBar");
const { BotEditorStore, initialState, reducer } = await import("@/state/store");
const { callMode, setCallMode } = await import("@/lib/call-mode");
const { currentCall, endCall } = await import("@/lib/call");
const { configureLiveMedia, liveMedia, resetLiveMedia } = await import("@/lib/live-call-media");

let liveKey: string;
let microphone: "allowed" | "refused";

const ada: Bot = {
  id: "ada", threadId: "thread-ada", name: "Ada", title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], voice: "voice-1",
  modelSelection: { instanceId: "claude", model: "m" },
};
const noKey = { configured: false, voice: "marin", readTypedReplies: true, idleMinutes: 5 };
const CLOUD = { cloudHome: true, tts: { configured: true, ready: true, voice: "preset" }, live: noKey } as AppState["config"];
const SERVER = { tts: { configured: true, ready: true, voice: "preset" }, live: noKey } as AppState["config"];
const OWN_VOICE = { tts: { configured: true, ready: true, voice: "voice-1" }, live: noKey } as AppState["config"];
const KEY_NEEDED = "Live calls use your own OpenAI key. Add it in Settings → AI → Other services.";

let pageState: AppState;
function Page({ config, children }: { config: AppState["config"]; children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, { ...initialState, config, bots: [ada] });
  pageState = state;
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children });
}

let root: Root;
let container: HTMLElement;
let requests: Array<{ path: string; method: string; body: unknown }>;
let getUserMedia: ReturnType<typeof vi.fn<(constraints: MediaStreamConstraints) => Promise<MediaStream>>>;
const track = { enabled: true, stop() {} };
const createPeer = () => ({
  iceGatheringState: "complete", connectionState: "new", localDescription: { sdp: "v=0" },
  addTrack() {}, createDataChannel: () => ({ close() {} }), createOffer: async () => ({ type: "offer", sdp: "v=0" }),
  setLocalDescription: async () => {}, setRemoteDescription: async () => {}, close() {},
}) as unknown as RTCPeerConnection;

function chat(config: AppState["config"]) {
  flushSync(() => root.render(createElement(Page, {
    config,
    children: [
      createElement(CallButton, { key: "call", bot: ada, placement: "composer" }),
      createElement(LiveCallBar, { key: "bar", bot: ada }),
    ],
  })));
}
const callButton = () => container.querySelector<HTMLButtonElement>("[data-call-button]");
const press = (element: Element | null) => {
  if (!element) throw new Error("nothing to press");
  flushSync(() => (element as HTMLElement).click());
};
const menuItems = () => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
const text = () => container.textContent ?? "";

async function firstLiveCall() {
  const button = callButton();
  expect(button?.getAttribute("aria-label")).toBe("Live call with Ada");
  expect(button?.querySelector(".bg-warning")).toBeNull();
  press(button);
  await vi.waitFor(() => expect(text()).toContain(KEY_NEEDED));
  expect(getUserMedia).toHaveBeenCalledTimes(1);
  expect(requests.map(({ path, method }) => `${method} ${path}`)).toEqual(["POST /api/live/session"]);
  expect(text()).not.toContain("Call unavailable");
  expect(container.querySelector("input")).toBeNull();
  const openApiKeys = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.trim() === "Open AI › Other services");
  press(openApiKeys ?? null);
  expect(text()).not.toContain(KEY_NEEDED);

  liveKey = "sk-live-test";
  press(callButton());
  await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(requests.filter(({ path }) => path === "/api/live/session")).toHaveLength(2));
  expect(liveMedia()).toMatchObject({ phase: "starting", botId: "ada", threadId: "thread-ada" });
  await vi.waitFor(() => expect(text()).toContain("Live with Ada"));
  expect(text()).not.toContain(KEY_NEEDED);
  expect(text()).not.toContain("Choose This computer");
  expect(requests.filter(({ path }) => path === "/api/config")).toEqual([]);
}

beforeEach(() => {
  vi.stubGlobal("localStorage", storage);
  setCallMode(null);
  stored.clear();
  fixture.mayRecord = false;
  requests = [];
  liveKey = "";
  microphone = "allowed";
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({ path, method, body });
    if (path === "/api/live/session" && method === "POST") {
      if (!liveKey) return new Response(JSON.stringify({ error: KEY_NEEDED, needsKey: true }), { status: 409 });
      return new Promise<Response>(() => {});
    }
    return new Response(JSON.stringify({ error: "not here" }), { status: 404 });
  });
  getUserMedia = vi.fn(async (_constraints: MediaStreamConstraints) => {
    if (microphone === "refused") throw new DOMException("Permission denied", "NotAllowedError");
    return { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
  });
  configureLiveMedia({ getUserMedia, createPeer });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  resetLiveMedia();
  endCall();
  setCallMode(null);
  vi.unstubAllGlobals();
});

describe("calling a bot from a browser", () => {
  it("in a browser on the person's Cloud, the first visit's call button is a Live call that points to API keys, then calls once a key is saved", async () => {
    expect(callMode()).toBeNull();
    chat(CLOUD);
    await firstLiveCall();
    expect(requests.filter((request) => request.method !== "GET").map(({ path, method }) => `${method} ${path}`))
      .toEqual(["POST /api/live/session", "POST /api/live/session"]);
  });

  it("where the page may record but no Fish Audio key is saved, the call stays Take turns and says what's missing, with one button to the key", () => {
    fixture.mayRecord = true;
    chat(OWN_VOICE);
    const label = "Add a Fish Audio or ElevenLabs key to take turns on calls";
    expect(callButton()?.getAttribute("aria-label")).toBe(label);
    press(container.querySelector('[aria-label="Call mode"]'));
    const [turns, live] = menuItems();
    expect(turns?.hasAttribute("aria-disabled")).toBe(false);
    expect(turns?.getAttribute("aria-checked")).toBe("true");
    expect(live?.getAttribute("aria-checked")).toBe("false");
    press(container.querySelector('[aria-label="Call mode"]'));

    press(callButton());
    expect(text()).toContain("On this computer, Take turns hears you through Fish Audio or ElevenLabs speech-to-text.");
    expect(text()).not.toContain("Start a Live call instead");
    expect(currentCall()).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(callMode()).toBeNull();
    const addKey = container.querySelector<HTMLButtonElement>("[data-call-add-key]");
    expect(addKey?.textContent).toBe("Add a key");
    press(addKey);
    expect(pageState).toMatchObject({ appSettingsOpen: true, appSettingsSection: "connections" });
    expect(container.querySelector("[data-call-add-key]")).toBeNull();
    expect(liveMedia().phase).toBe("idle");
  });

  it("keeps an explicit Live pick where taking turns can run", () => {
    fixture.mayRecord = true;
    setCallMode("live");
    chat(OWN_VOICE);
    expect(callButton()?.getAttribute("aria-label")).toBe("Live call with Ada");
  });

  it("with a Fish Audio key, Take turns is on and says where the voice goes", () => {
    fixture.mayRecord = true;
    chat({ ...OWN_VOICE, savedKeys: { fishAudioKey: { configured: true } } } as AppState["config"]);
    expect(callButton()?.getAttribute("aria-label")).toBe("Call Ada");
    press(container.querySelector('[aria-label="Call mode"]'));
    const [turns] = menuItems();
    expect(turns?.hasAttribute("aria-disabled")).toBe(false);
    expect(turns?.textContent).toContain("Fish Audio (or ElevenLabs, if that's the key you saved) turns what you say into text, so your voice goes there.");
  });

  it("in a browser with no microphone support, says how to make the call, and no key is asked for", async () => {
    resetLiveMedia();
    expect(globalThis.navigator.mediaDevices).toBeUndefined();
    chat(SERVER);
    press(callButton());
    await vi.waitFor(() => expect(text()).toContain("Live calls need a microphone, and this window can't use one. Open DmzBot at a secure https address to make the call."));
    expect(text()).not.toContain("WebRTC");
    expect(text()).not.toContain(KEY_NEEDED);
    expect(requests.filter((request) => request.method !== "GET")).toEqual([]);
  });
});
