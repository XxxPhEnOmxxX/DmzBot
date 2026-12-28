// @vitest-environment happy-dom
// The real provider and its stream: where the app opens, and that a conversation is read only while it is on the screen,
// never for being selected on the Studio's map.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAST_CONVERSATION_KEY } from "@/lib/last-conversation";
import type { Action, AppState, BotAnnouncement } from "./store";

class FixtureEventSource {
  static last: FixtureEventSource;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string; lastEventId?: string }) => void) | null = null;
  constructor(readonly url: string) { FixtureEventSource.last = this; }
  close() {}
  send(frame: object, id?: string) { this.onmessage?.({ data: JSON.stringify(frame), lastEventId: id }); }
}

const owner = (id: string, updatedAt = 1_000, more: Partial<BotAnnouncement> = {}): BotAnnouncement => ({
  id, threadId: `${id}-thread`, name: id, title: "", description: "", notifications: true, unread: true, color: "green",
  modelSelection: { instanceId: "fake", model: "m" },
  tasks: [{ threadId: `${id}-thread`, title: "Thread", createdAt: 1, updatedAt, approvalMode: "ask", unread: true }], ...more,
});
const room = { id: "closing", threadId: "closing-thread", name: "Fechamento", memberIds: ["payables"], messages: [], unread: true, tasks: [{ threadId: "closing-thread", title: "Main", createdAt: 1, updatedAt: 1, unread: true }] };
const PLACE = "dmz-studio-place";
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

let seen!: AppState, dispatch!: (action: Action) => void, reads: string[], root: Root | undefined, cursor = 0;
let visible: typeof import("./thread-navigation").visibleNotificationThread, held: typeof import("./read-visible").shownChatHeldUnread;
let openThread: typeof import("./thread-navigation").openThread;
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const run = async (action: Action) => { flushSync(() => dispatch(action)); await settle(); };
const unread = (id: string) => [...seen.bots, ...seen.groups].find((one) => one.id === id)?.tasks?.[0]?.unread;
const announce = async (bot: BotAnnouncement) => {
  FixtureEventSource.last.send({ kind: "bot", bot }, `run:${++cursor}`);
  flushSync(() => dispatch({ type: "connected", value: true }));
  await settle();
};

/** A page loaded with these bots, before the stream says hello. */
async function page(bots: BotAnnouncement[], groups: unknown[] = []) {
  root?.unmount();
  vi.resetModules();
  vi.stubGlobal("fetch", (path: string) => {
    if (path.endsWith("/read")) { reads.push(path); return json({}); }
    if (path.startsWith("/api/bots?")) return json({ bots, groups });
    if (path.startsWith("/api/routines")) return json({ routines: [], runs: [] });
    if (path.startsWith("/api/webhooks")) return json({ webhooks: [], attempts: [] });
    return json(path.startsWith("/api/instances") ? { instances: [] } : path.startsWith("/api/config") ? {} : { ok: true });
  });
  const { StoreProvider, useStore } = await import("./store");
  ({ visibleNotificationThread: visible, openThread } = await import("./thread-navigation"));
  ({ shownChatHeldUnread: held } = await import("./read-visible"));
  function Probe() { ({ state: seen, dispatch } = useStore()); return null; }
  root = createRoot(document.body.appendChild(document.createElement("div")));
  flushSync(() => root!.render(createElement(StoreProvider, null, createElement(Probe))));
  await settle();
}
const hello = async () => { FixtureEventSource.last.send({ kind: "hello", resumed: false, cursor: "run:0" }); await settle(); };
const load = async (...given: Parameters<typeof page>) => { await page(...given); await hello(); };

beforeEach(() => {
  reads = [];
  sessionStorage.clear();
  localStorage.setItem(LAST_CONVERSATION_KEY, "payables");
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});
afterEach(() => { root?.unmount(); root = undefined; localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("opening", () => {
  it("opens on the map with several bots, and nothing on it is read", async () => {
    await load([owner("payables"), owner("release")]);
    expect(seen.activeView).toBe("studio");
    await announce(owner("payables", 2_000));
    await announce(owner("release", 2_000));
    window.dispatchEvent(new Event("focus"));
    expect(reads).toEqual([]);
    expect([unread("payables"), unread("release")]).toEqual([true, true]);
    expect(visible(seen, "payables-thread")).toBeNull();
  });

  it("opens the only bot, which stays unread until the person opens it", async () => {
    localStorage.clear();
    await load([owner("visits", 1_000, { yourAccess: "view" }), owner("payables")]);
    expect(seen).toMatchObject({ activeView: "chat", selectedId: "payables" });
    await announce(owner("payables", 2_000));
    expect(reads).toEqual([]);
    expect([unread("payables"), held(seen)]).toEqual([true, true]);
    await run({ type: "select", id: "payables" });
    expect(reads).toEqual(["/api/bots/payables/read"]);
    expect(unread("payables")).toBe(false);
  });

  it("goes back to the map, or to the conversation, that this tab had", async () => {
    await load([owner("payables"), owner("release")]);
    await run({ type: "select", id: "release" });
    localStorage.setItem(LAST_CONVERSATION_KEY, "payables");
    await page([owner("payables"), owner("release")]);
    expect(seen.activeView, "before the first snapshot").toBe("chat");
    await hello();
    expect(seen, "another tab's last conversation does not matter").toMatchObject({ activeView: "chat", selectedId: "release" });
    await run({ type: "showStudio" });
    await load([owner("payables")]);
    expect(seen.activeView, "one bot, but the map was open").toBe("studio");
  });

  it("goes back to a room", async () => {
    sessionStorage.setItem(PLACE, JSON.stringify({ view: "chat", botId: "closing" }));
    await load([owner("payables")], [room]);
    expect(seen).toMatchObject({ activeView: "chat", selectedId: "closing" });
  });

  it("opens on the map when the conversation is gone, never on another", async () => {
    sessionStorage.setItem(PLACE, JSON.stringify({ view: "chat", botId: "gone" }));
    await load([owner("payables"), owner("release")]);
    expect(seen.activeView).toBe("studio");
  });

  it("leaves the person where they went before the first snapshot, and later ones move nobody", async () => {
    await page([owner("payables")]);
    await run({ type: "showRoutines" });
    await hello();
    expect(seen.activeView).toBe("routines");
    await run({ type: "showStudio" });
    await hello();
    expect(seen.activeView).toBe("studio");
  });
});

describe("a conversation beside the map", () => {
  beforeEach(() => load([owner("payables"), owner("release")], [room]));

  it("is read while it is open, and not once it is closed with its bot still selected", async () => {
    await run({ type: "select", id: "payables" });
    expect(unread("payables")).toBe(false);
    reads = [];
    await announce(owner("payables", 2_000));
    expect(reads).toEqual(["/api/bots/payables/read"]);
    expect(visible(seen, "payables-thread")).not.toBeNull();

    await run({ type: "showStudio" });
    expect(seen).toMatchObject({ activeView: "studio", selectedId: "payables" });
    reads = [];
    await announce(owner("payables", 3_000));
    expect(reads).toEqual([]);
    expect(unread("payables")).toBe(true);
    expect(visible(seen, "payables-thread"), "a reply notifies").toBeNull();
  });

  it("closes with the thread beside it, which stops being read", async () => {
    await run({ type: "select", id: "payables" });
    await run({ type: "openForkPanel", panel: { kind: "bot", ownerId: "release", threadId: "release-thread" } } as unknown as Action);
    await run({ type: "showStudio" });
    expect(seen.forkPanel).toBeNull();
    reads = [];
    await announce(owner("release", 3_000));
    expect(reads).toEqual([]);
  });

  it("closes its panels", async () => {
    await run({ type: "select", id: "payables" });
    await run({ type: "toggleComputer", open: true });
    await run({ type: "showStudio" });
    expect(seen).toMatchObject({ computerOpen: false, settingsOpen: false, inspectorOpen: false, activityOpen: false });
  });

  it("opens from a link or a notification", async () => {
    openThread(dispatch, { botId: "release", threadId: "release-thread" }, seen, true);
    await settle();
    expect(seen).toMatchObject({ activeView: "chat", selectedId: "release" });
  });

  it("opens a room, and closing it leaves the room unread again", async () => {
    await run({ type: "select", id: "closing" });
    expect(seen).toMatchObject({ activeView: "chat", selectedId: "closing" });
    expect(unread("closing")).toBe(false);
    await run({ type: "showStudio" });
    FixtureEventSource.last.send({ kind: "group", group: room }, `run:${++cursor}`);
    await run({ type: "connected", value: true });
    expect(unread("closing")).toBe(true);
  });

  it("is not opened by leaving a page that was opened from the map", async () => {
    await run({ type: "showPublishedApps" });
    await run({ type: "showRoutines" });
    await run({ type: "leavePage" });
    expect(seen.activeView).toBe("studio");
    await run({ type: "select", id: "payables" });
    await run({ type: "showTeamFiles" });
    await run({ type: "leavePage" });
    expect(seen).toMatchObject({ activeView: "chat", selectedId: "payables" });
  });
});
