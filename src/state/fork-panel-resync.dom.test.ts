// @vitest-environment happy-dom
// Proof of 2026-12-27-32, item 8: a reply lands while the live stream is down and the server cannot replay it.
import { createElement, type Dispatch } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Action, AppState, BotAnnouncement, Message } from "./store";

class FixtureEventSource {
  static opened: FixtureEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string; lastEventId?: string }) => void) | null = null;
  constructor(readonly url: string) { FixtureEventSource.opened.push(this); }
  close() {}
  send(frame: object) { this.onmessage?.({ data: JSON.stringify(frame) }); }
}

const row = (id: string, at: number, parentId: string | null): Message => ({ id, at, role: "bot", kind: "text", text: id, parentId } as Message);

describe("the thread side panel after a reconnection without replay", () => {
  const main = [row("main-1", 1, null)];
  const fork = [row("fork-1", 2, null)];
  let seen!: AppState;
  let dispatch!: Dispatch<Action>;
  let root: Root;
  const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  const bot = (): BotAnnouncement => ({
    id: "a", threadId: "a-t", name: "a", title: "", description: "", notifications: true, unread: false, color: "green",
    modelSelection: { instanceId: "fake", model: "m" },
    tasks: [{ threadId: "a-t", title: "Thread", createdAt: 1 }, { threadId: "a-fork", title: "Fork", createdAt: 2 }],
    messages: [...main], hasMore: false, activeLeafId: main.at(-1)!.id,
  } as BotAnnouncement);

  beforeAll(async () => {
    vi.stubGlobal("EventSource", FixtureEventSource);
    vi.stubGlobal("fetch", (path: string) => {
      if (path.startsWith("/api/bots?")) return json({ bots: [bot()], groups: [] });
      if (path.startsWith("/api/threads/a-fork/messages")) return json({ messages: [...fork], hasMore: false, activeLeafId: fork.at(-1)!.id });
      return json({});
    });
    const { StoreProvider, useStore } = await import("./store");
    function Probe() {
      ({ state: seen, dispatch } = useStore());
      return null;
    }
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    flushSync(() => root.render(createElement(StoreProvider, null, createElement(Probe))));
    await vi.waitFor(() => expect(FixtureEventSource.opened.length).toBeGreaterThan(0));
    FixtureEventSource.opened[0]!.send({ kind: "hello", resumed: false, cursor: "run:0" });
    await vi.waitFor(() => expect(seen.bots).toHaveLength(1));
    flushSync(() => dispatch({ type: "openForkPanel", kind: "bot", ownerId: "a", threadId: "a-fork" }));
    await vi.waitFor(() => expect(seen.forkPanel?.messages.map((message) => message.id)).toEqual(["fork-1"]));

    FixtureEventSource.opened[0]!.onerror?.();
    main.push(row("main-2", 3, "main-1"));
    fork.push(row("fork-2", 4, "fork-1"));
    await vi.waitFor(() => expect(FixtureEventSource.opened.length).toBe(2), { timeout: 10_000 });
    FixtureEventSource.opened[1]!.send({ kind: "hello", resumed: false, cursor: "run2:0" });
    // The main conversation is read again: the reconnection did ask for a new snapshot.
    await vi.waitFor(() => expect(seen.bots[0]!.messages.map((message) => message.id)).toEqual(["main-1", "main-2"]));
  }, 30_000);
  afterAll(() => {
    root.unmount();
    vi.unstubAllGlobals();
  });

  it("shows what arrived in the panel's thread while the stream was down", async () => {
    await vi.waitFor(() => expect(seen.forkPanel?.messages.map((message) => message.id)).toEqual(["fork-1", "fork-2"]), { timeout: 3_000 });
    // The panel stays open on its rows, and follows the branch the server shows.
    expect(seen.forkPanel).toMatchObject({ threadId: "a-fork", loading: false, loadFailed: false, activeLeafId: "fork-2" });
  });
});
