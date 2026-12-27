// @vitest-environment happy-dom
// The real provider: an action the server refuses goes back to how it was, and the person is told why.
import { createElement, type Dispatch } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Action, AppState, BotAnnouncement, Message } from "./store";

class FixtureEventSource {
  static opened: FixtureEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string; lastEventId?: string }) => void) | null = null;
  constructor(readonly url: string) { FixtureEventSource.opened.push(this); }
  close() {}
  send(frame: object, id?: string) { this.onmessage?.({ data: JSON.stringify(frame), lastEventId: id }); }
}

const card = (id: string, requestId?: string): Message => ({
  id, role: "bot", kind: "options", at: 1,
  card: { title: "Which one?", subtitle: "", options: ["Left", "Right"], ...(requestId ? { requestId, requestType: "question" as const } : {}) },
});
const text = (id: string, parentId?: string): Message => ({ id, role: "user", kind: "text", text: id, at: 1, ...(parentId ? { parentId } : {}) });
const profile = (id: string, messages: Message[], activeLeafId?: string): BotAnnouncement => ({
  id, threadId: `${id}-thread`, name: id, title: "", description: "", notifications: true, unread: false, color: "green",
  modelSelection: { instanceId: "fake", model: "m" }, tasks: [{ threadId: `${id}-thread`, title: "Thread", createdAt: 1 }],
  messages, ...(activeLeafId ? { activeLeafId } : {}),
});
const bots = [
  profile("asking", [card("ask", "request-ask"), card("settled", "request-settled")]),
  profile("quiz", [card("choice"), card("intro")]),
  profile("typist", [card("quiz")]),
  profile("forked", [text("root"), text("one", "root"), text("two", "root"), text("three", "root")], "one"),
  profile("idle", []),
];

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const refused = () => json({ error: "the server said no" }, 500);
let fail: (path: string, method: string) => Promise<Response> | undefined = () => undefined;
const writes: string[] = [];

const { StoreProvider, useStore } = await import("./store");
let seen!: AppState;
let dispatch!: Dispatch<Action>;
function Probe() {
  ({ state: seen, dispatch } = useStore());
  return null;
}
let root: Root;
let cursor = 0;
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const act = (action: Action) => flushSync(() => dispatch(action));
const bot = (id: string) => seen.bots.find((candidate) => candidate.id === id)!;
const cardOf = (botId: string, id: string) => bot(botId).messages.find((message) => message.id === id)!.card!;

beforeAll(async () => {
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", (path: string, options?: RequestInit) => {
    const method = options?.method ?? "GET";
    if (method !== "GET") writes.push(`${method} ${path}`);
    const failed = fail(path, method);
    if (failed) return failed;
    if (path.startsWith("/api/bots?")) return json({ bots, groups: [] });
    if (path.startsWith("/api/instances")) return json({ instances: [] });
    if (path.startsWith("/api/routines")) return json({ routines: [], runs: [] });
    if (path.startsWith("/api/webhooks")) return json({ webhooks: [], attempts: [] });
    return json({});
  });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Probe))));
  await settle();
  FixtureEventSource.opened[0]!.send({ kind: "hello", resumed: false, cursor: "run:0" });
  await settle();
});
beforeEach(() => {
  fail = () => undefined;
  writes.length = 0;
  act({ type: "error", message: null });
});
afterAll(() => {
  root.unmount();
  vi.unstubAllGlobals();
});

describe("dismissing a card the server does not take", () => {
  it("brings back a waiting question and says why", async () => {
    fail = (path) => path.endsWith("/respond") ? refused() : undefined;
    act({ type: "dismissCard", botId: "asking", messageId: "ask" });
    expect(cardOf("asking", "ask").dismissed).toBe(true);
    await settle();
    expect(cardOf("asking", "ask").dismissed).toBeUndefined();
    expect(seen.error).toBe("the server said no");
  });

  it("brings back a card with nothing waiting on it", async () => {
    fail = (path) => path.includes("/cards/") ? refused() : undefined;
    act({ type: "dismissCard", botId: "quiz", messageId: "intro" });
    await settle();
    expect(cardOf("quiz", "intro").dismissed).toBeUndefined();
    expect(seen.error).toBe("the server said no");
  });

  it("keeps a card the server settled while the request was out", async () => {
    let release!: () => void;
    fail = (path) => path.endsWith("/respond")
      ? new Promise((resolve) => { release = () => resolve(new Response("{}", { status: 409 })); }) : undefined;
    act({ type: "dismissCard", botId: "asking", messageId: "settled" });
    await settle();
    const message = card("settled", "request-settled");
    FixtureEventSource.opened[0]!.send({ kind: "message.patch", threadId: "asking-thread",
      message: { ...message, card: { ...message.card, dismissed: true } } }, `run:${++cursor}`);
    await settle();
    release();
    await settle();
    expect(cardOf("asking", "settled").dismissed).toBe(true);
  });

  it("brings back the opening quiz when sending over it could not record the dismissal", async () => {
    fail = (path) => path.includes("/cards/") ? refused() : undefined;
    act({ type: "send", botId: "typist", text: "hello" });
    await settle();
    expect(cardOf("typist", "quiz").dismissed).toBeUndefined();
    expect(seen.error).toBe("the server said no");
  });
});

describe("answering a card that is sent as a message", () => {
  it("reopens it and records nothing when the message did not arrive", async () => {
    fail = (path) => path.endsWith("/messages") ? refused() : undefined;
    act({ type: "answerCard", botId: "quiz", messageId: "choice", answer: "Left" });
    expect(cardOf("quiz", "choice")).toMatchObject({ answered: "Left", dismissed: true });
    await settle();
    expect(cardOf("quiz", "choice").answered).toBeUndefined();
    expect(cardOf("quiz", "choice").dismissed).toBeUndefined();
    expect(writes).not.toContain("PATCH /api/bots/quiz/cards/choice");
    expect(seen.error).toBe("the server said no");
  });
});

describe("switching branches", () => {
  const switching = (path: string) => path.endsWith("/active-branch") ? refused() : undefined;

  it("goes back to the branch the server is on", async () => {
    fail = switching;
    act({ type: "switchBranch", botId: "forked", messageId: "two" });
    expect(bot("forked").activeLeafId).toBe("two");
    await settle();
    expect(bot("forked").activeLeafId).toBe("one");
    expect(seen.error).toBe("the server said no");
  });

  it("goes back to it after two switches in a row both fail", async () => {
    fail = switching;
    act({ type: "switchBranch", botId: "forked", messageId: "two" });
    act({ type: "switchBranch", botId: "forked", messageId: "three" });
    await settle();
    expect(bot("forked").activeLeafId).toBe("one");
  });
});

describe("marking as unread", () => {
  it("takes the mark back when the server did not take it", async () => {
    fail = (path, method) => method === "PATCH" && path === "/api/bots/idle" ? refused() : undefined;
    act({ type: "markUnread", botId: "idle" });
    expect(bot("idle").unread).toBe(true);
    await settle();
    expect(bot("idle").unread).toBe(false);
    expect(seen.error).toBe("the server said no");
  });
});
