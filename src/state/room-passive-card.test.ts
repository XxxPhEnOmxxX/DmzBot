// @vitest-environment happy-dom
// The real provider: a card with no request behind it, answered in a room, reaches the room as a message.
import { createElement, type Dispatch } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Action, AppState, Message } from "./store";

class FixtureEventSource {
  static opened: FixtureEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string; lastEventId?: string }) => void) | null = null;
  constructor(readonly url: string) { FixtureEventSource.opened.push(this); }
  close() {}
}

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const card: Message = { id: "pick", role: "bot", kind: "options", at: 1, from: { botId: "watcher", name: "Watcher", color: "green" }, card: { title: "Which one?", subtitle: "", options: ["Left", "Right"] } };
const room = { id: "room", name: "Room", threadId: "room-thread", memberIds: ["watcher"], messages: [card], tasks: [{ threadId: "room-thread", title: "Thread", createdAt: 1 }], unread: false, working: false, bulletin: "", defaultResponder: { kind: "auto" } };

const { StoreProvider, useStore } = await import("./store");

it("posts the answer to the room, replying to the card, and reopens the card when that fails", async () => {
  const writes: Array<{ path: string; body: unknown }> = [];
  let refuse = false;
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", (path: string, options?: RequestInit) => {
    if ((options?.method ?? "GET") !== "GET") {
      writes.push({ path, body: options?.body ? JSON.parse(String(options.body)) : undefined });
      if (refuse) return json({ error: "the server said no" }, 500);
    }
    if (path.startsWith("/api/bots?")) return json({ bots: [], groups: [room] });
    if (path.startsWith("/api/instances")) return json({ instances: [] });
    if (path.startsWith("/api/routines")) return json({ routines: [], runs: [] });
    if (path.startsWith("/api/webhooks")) return json({ webhooks: [], attempts: [] });
    return json({});
  });
  let seen!: AppState, dispatch!: Dispatch<Action>;
  const Probe = () => { ({ state: seen, dispatch } = useStore()); return null; };
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Probe))));
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
  await settle();
  FixtureEventSource.opened[0]!.onmessage?.({ data: JSON.stringify({ kind: "hello", resumed: false, cursor: "run:0" }) });
  await settle();
  const shown = () => seen.groups[0]!.messages.find((message) => message.id === "pick")!.card!;
  const answer = () => flushSync(() => dispatch({ type: "answerCard", botId: "watcher", groupId: "room", threadId: "room-thread", messageId: "pick", answer: "Left" }));

  refuse = true;
  answer();
  await settle();
  expect(shown().answered).toBeUndefined();
  expect(seen.error).toBe("the server said no");

  refuse = false;
  writes.length = 0;
  answer();
  await settle();
  expect(writes).toEqual([{ path: "/api/groups/room/messages", body: { text: "Left", replyToId: "pick", threadId: "room-thread", mode: "chat" } }]);
  expect(shown().answered).toBe("Left");
  root.unmount();
  vi.unstubAllGlobals();
});
