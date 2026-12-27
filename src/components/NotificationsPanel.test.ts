import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initialState, StoreContext, type Bot } from "@/state/store";
import type { NotificationLogEntry } from "../../shared/notification";
import { ALL_BOTS, filterNotifications, notificationBots, notificationBotForAvatar, notificationThreadName, NotificationsPanel } from "./NotificationsPanel";
import { postNotificationRead } from "@/state/notification-click";
import { loadLocale, setLocale } from "@/lib/i18n";

const state = {
  bots: [{ id: "b1", threadId: "t-main", tasks: [{ threadId: "t-main", title: "Notification Pane" }, { threadId: "t-2", title: "Hotpatches" }] }],
  groups: [{ threadId: "g-main", name: "Mantis-email & co.", tasks: [{ threadId: "g-task", title: "Skill rollout" }] }],
};

describe("a row in the bell", () => {
  const scout: Bot = { id: "scout", threadId: "main", name: "Scout", title: "", description: "", notifications: true, color: "green", unread: false, modelSelection: { instanceId: "fake", model: "m" }, messages: [],
    tasks: [{ threadId: "main", title: "Main", createdAt: 1 }, { threadId: "work", title: "@CoS · work", createdAt: 2 }] };
  const entry = (threadId: string): NotificationLogEntry => ({ id: "n1", at: 1, read: true, kind: "done", botId: "scout", botName: "Scout", threadId, title: "Scout finished", body: "Done" });
  function click(notification: NotificationLogEntry, { bots = [scout], pinned = false } = {}) {
    const dispatch = vi.fn();
    const rows: ReactElement<{ onOpen: () => void }>[] = [];
    const walk = (node: ReactNode) => Children.forEach(node, (child) => {
      if (!isValidElement<{ children?: ReactNode; onOpen?: () => void }>(child)) return;
      if (child.props.onOpen) rows.push(child as ReactElement<{ onOpen: () => void }>);
      walk(child.props.children);
    });
    const state = { ...initialState, bots, notifications: [notification], notificationsOpen: true, notificationsPinned: pinned };
    function Capture() { walk(NotificationsPanel()); return null; }
    renderToStaticMarkup(createElement(StoreContext.Provider, { value: { state, dispatch } as never }, createElement(Capture)));
    rows[0]!.props.onOpen();
    return dispatch.mock.calls.map(([action]) => action);
  }

  it.each(["done", "spend"] as const)("opens and reveals the thread of a %s notification", (kind) => {
    const actions = click({ ...entry("work"), kind });
    expect(actions).toContainEqual({ type: "switchTask", botId: "scout", threadId: "work" });
    expect(actions).toContainEqual({ type: "revealThread", threadId: "work" });
  });

  it("says so when that thread is gone, never landing silently on another chat", () => {
    expect(click(entry("deleted"))).toContainEqual({ type: "notice", notice: { kind: "thread-gone", botName: "Scout" } });
  });

  describe("a spend alert without a thread", () => {
    const spend = { ...entry(""), kind: "spend", title: "Monthly spend limit reached", read: false } as const;
    const read = { type: "notificationRead", id: "n1" };
    const close = { type: "toggleNotifications", open: false };

    afterEach(() => vi.unstubAllGlobals());

    it("marks it read and selects the visible bot without revealing an empty thread", () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
      vi.stubGlobal("fetch", fetchMock);
      expect(click(spend)).toEqual([read, { type: "select", id: "scout" }, close]);
      expect(fetchMock).toHaveBeenCalledWith("/api/notifications/n1/read", expect.objectContaining({ method: "POST" }));
    });

    it.each([false, true])("only marks it read and respects the pin when the bot is unavailable (pinned: %s)", (pinned) => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
      expect(click(spend, { bots: [], pinned })).toEqual(pinned ? [read] : [read, close]);
    });
  });
});

describe("a row stored before notifications spoke plain text", () => {
  const scout: Bot = { id: "scout", threadId: "main", name: "Scout", title: "", description: "", notifications: true, color: "green", unread: false, modelSelection: { instanceId: "fake", model: "m" }, messages: [], tasks: [] };
  it("shows its Markdown as the readable line", () => {
    const state = { ...initialState, bots: [scout], notifications: [{ id: "n1", at: 1, read: true, kind: "done" as const, botId: "scout", botName: "Scout", threadId: "main", title: "Scout finished", body: "**Facture reçue** — [voir](https://example.com)" }] };
    const html = renderToStaticMarkup(createElement(StoreContext.Provider, { value: { state, dispatch: vi.fn() } as never }, createElement(NotificationsPanel)));
    expect(html).toContain("Facture reçue — voir");
    expect(html).not.toContain("**");
  });
});

describe("notificationThreadName", () => {
  it("finds a bot task title", () => {
    expect(notificationThreadName({ botId: "b1", threadId: "t-2" }, state)).toBe("Hotpatches");
  });
  it("finds a room task title, else the room name", () => {
    expect(notificationThreadName({ botId: "b1", threadId: "g-task" }, state)).toBe("Skill rollout");
    expect(notificationThreadName({ botId: "b1", threadId: "g-main" }, state)).toBe("Mantis-email & co.");
  });
  it("names the all-team room and an untitled conversation in the viewer's language", async () => {
    const groups = [{ threadId: "g-main", name: "Everyone", defaultKind: "team" as const, tasks: [{ threadId: "g-task", title: "New task" }] }];
    await loadLocale("pt-br");
    expect(notificationThreadName({ botId: "b1", threadId: "g-main" }, { bots: [], groups })).toBe("Todos");
    expect(notificationThreadName({ botId: "b1", threadId: "g-task" }, { bots: [], groups })).toBe("Conversa sem título");
    setLocale("en");
  });
  it("does not match empty thread ids on rooms or bots", () => {
    const entry = { botId: "b1", threadId: "" };
    const groups = [{ threadId: "", name: "Room" }];
    const bots = [{ id: "b1", threadId: "", tasks: [{ threadId: "", title: "Bot task" }] }];
    expect(notificationThreadName(entry, { bots: [], groups })).toBeNull();
    expect(notificationThreadName(entry, { bots, groups: [] })).toBeNull();
  });

  it("returns null for an unknown thread", () => {
    expect(notificationThreadName({ botId: "b1", threadId: "gone" }, state)).toBeNull();
  });
});

describe("bot filter", () => {
  const rows = [
    { botId: "b2", botName: "Dev" },
    { botId: "b1", botName: "Claw1" },
    { botId: "b2", botName: "Dev" },
  ];
  it("lists each bot once, sorted by name", () => {
    expect(notificationBots(rows)).toEqual([{ id: "b1", name: "Claw1" }, { id: "b2", name: "Dev" }]);
  });
  it("filters to one bot, or returns everything for all", () => {
    expect(filterNotifications(rows, "b2")).toHaveLength(2);
    expect(filterNotifications(rows, ALL_BOTS)).toHaveLength(3);
    expect(filterNotifications(rows, "none")).toHaveLength(0);
  });
});

describe("notificationBotForAvatar", () => {
  const bots = [{ id: "a" }, { id: "b" }];
  it("finds the bot that sent the notification", () => {
    expect(notificationBotForAvatar({ botId: "b" }, bots)).toBe(bots[1]);
  });
  it("returns null for workspace events or deleted bots", () => {
    expect(notificationBotForAvatar({ botId: "gone" }, bots)).toBeNull();
  });
});

describe("postNotificationRead", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body });

  it("does nothing more when the server accepts the request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(true));
    vi.stubGlobal("fetch", fetchMock);
    const dispatch = vi.fn();
    await postNotificationRead("/api/notifications/read-all", dispatch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("reloads the feed from the server after an HTTP error", async () => {
    const feed = [{ id: "n1" }];
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(false)).mockResolvedValueOnce(reply(true, { notifications: feed }));
    vi.stubGlobal("fetch", fetchMock);
    const dispatch = vi.fn();
    await postNotificationRead("/api/notifications/n1/read", dispatch);
    expect(dispatch).toHaveBeenCalledWith({ type: "notificationsHydrated", notifications: feed });
  });

  it("reloads the feed after a network error, and stays quiet if that fails too", async () => {
    const feed = [{ id: "n1" }];
    const dispatch = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(reply(true, { notifications: feed })));
    await postNotificationRead("/api/notifications/n1/read", dispatch);
    expect(dispatch).toHaveBeenCalledWith({ type: "notificationsHydrated", notifications: feed });
    dispatch.mockClear();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    await expect(postNotificationRead("/api/notifications/n1/read", dispatch)).resolves.toBeUndefined();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
