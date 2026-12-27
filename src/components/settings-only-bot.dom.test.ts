// @vitest-environment happy-dom
// A bot this person manages but does not read (settingsOnly) is theirs to configure: nowhere offers them a
// conversation with it (2026-12-14-30). The same holds for a bot they may only view.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { t } from "@/lib/i18n";
import { initialState, StoreContext, type AppState, type Bot, type Group } from "@/state/store";

const api = vi.hoisted(() => vi.fn(() => new Promise<unknown>(() => {})));
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<typeof import("@/lib/use-permission")>(), useCan: () => false }));
vi.mock("@/lib/thread-preferences", async (original) => ({ ...await original<typeof import("@/lib/thread-preferences")>(), useShowThreads: () => true }));
const mode = vi.hoisted(() => ({ advanced: true }));
vi.mock("@/lib/interface-mode", async (original) => ({ ...await original<typeof import("@/lib/interface-mode")>(), useAdvancedMode: () => mode.advanced }));
vi.mock("./SidebarPopoverMenu", async (original) => ({
  ...await original<typeof import("./SidebarPopoverMenu")>(),
  SidebarPopoverMenu: () => null,
}));

import { NewThreadButton as FolderNewThreadButton } from "./BotProjects";
import { NewThreadButton as PanelNewThreadButton } from "./bot-panel/Conversations";
import { NewAutomation } from "./automations/NewAutomation";
import { useChatMoreItems } from "./ChatMoreMenu";
import { EmptyChat } from "./ChatEmptyState";
import { ManageMembersPanel } from "./ManageMembersPanel";
import { NewThreadHeaderButton } from "./NewThreadHeaderButton";
import { PinnedCircleThreadPanel } from "./PinnedCircleThreads";
import { BotContextMenu } from "./Sidebar";
import { SidebarNewChatPanel } from "./SidebarNewChatPanel";
import { NewRoomPanel } from "./SidebarNewRoomPanel";
import { ThreadFoldChevron } from "./SidebarThreadLabels";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bot = (over: Partial<Bot> = {}): Bot => ({
  id: "scout", threadId: "scout-main", name: "Scout", title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "claude", model: "test" }, messages: [], tasks: [{ threadId: "scout-main", title: "Main", createdAt: 1 }], yourAccess: "edit", ...over,
});
const READ = bot();
const UNREAD = bot({ settingsOnly: true });
const VIEWED = bot({ yourAccess: "view" });

let root: Root | null = null;
function render(child: ReturnType<typeof createElement>, state: Partial<AppState> = {}): string {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: { ...initialState, ...state } as AppState, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn() };
  act(() => root!.render(createElement(StoreContext.Provider, { value: value as never }, child)));
  return document.body.innerHTML;
}
afterEach(() => { act(() => root?.unmount()); root = null; });

const noop = () => {};
function ChatMoreKeys({ target }: { target: Bot }) {
  return createElement("output", null, useChatMoreItems(target).items.map((item) => item.key).join(" "));
}
const rowProps = (target: Bot) => ({ bot: target, selected: false, pendingQueued: {}, density: "comfortable", query: "", dispatch: noop, onMenu: noop, reveal: null });
const menu = (target: Bot) => createElement(BotContextMenu, {
  menu: { botId: target.id, x: 0, y: 0 }, onClose: noop, onArchive: noop, onDelete: noop, onMoveToSection: noop, onNewFolder: noop, onNewTaskFolder: noop, onRename: noop,
});

const SURFACES: Array<[name: string, screen: (target: Bot) => ReturnType<typeof createElement>, offer: string]> = [
  ["the chat header's new thread", (target) => createElement(NewThreadHeaderButton, { botId: target.id }), "data-new-thread"],
  ["the chat menu's new thread", (target) => createElement(ChatMoreKeys, { target }), "new-thread"],
  ["the sidebar row's new thread", (target) => createElement(ThreadFoldChevron, { bot: target, dispatch: noop }), "data-bot-new-thread"],
  ["the thread menu's new thread", (target) => createElement(FolderNewThreadButton, { bot: target }), "New thread"],
  ["the bot panel's new thread", (target) => createElement(PanelNewThreadButton, { bot: target, className: "", iconSize: 14 }), "data-conversations-new"],
  ["the pinned circle's new thread and folder", (target) => createElement(PinnedCircleThreadPanel, rowProps(target) as never), "New thread"],
  ["the chat's more menu", (target) => createElement(ChatMoreKeys, { target }), "start-fresh"],
  ["the bot's menu", (target) => menu(target), "New thread"],
  ["the new chat list", () => createElement(SidebarNewChatPanel, { anchor: null, onClose: noop, onNewGroup: noop }), "Scout"],
  ["the new group chat list", () => createElement(NewRoomPanel, { onClose: noop }), "Scout"],
  ["a room's members to add", () => createElement(ManageMembersPanel, { group: { id: "room", name: "Room", memberIds: [] } as unknown as Group, onClose: noop, triggerRef: { current: null } }), "Scout"],
  ["an empty chat's invitation to write", (target) => createElement(EmptyChat, { bot: target }), "Send a message"],
];

describe.each(SURFACES)("%s", (_name, screen, offer) => {
  const shown = (target: Bot) => render(screen(target), { bots: [target] });

  it("is there for a bot the person reads", () => { expect(shown(READ)).toContain(offer); });
  it("is not there for a bot they manage without reading", () => { expect(shown(UNREAD)).not.toContain(offer); });
  it("is not there for a bot they only view", () => { expect(shown(VIEWED)).not.toContain(offer); });
});

it("keeps a member already in a room listed, so whoever manages the room can still remove it", () => {
  const room = { id: "room", name: "Room", memberIds: [UNREAD.id] } as unknown as Group;
  expect(render(createElement(ManageMembersPanel, { group: room, onClose: noop, triggerRef: { current: null } }), { bots: [UNREAD] })).toContain("Scout");
});

it("keeps search, copy and download for a viewed bot with messages, and drops them where there is nothing to read", () => {
  const keys = (target: Bot) => render(createElement(ChatMoreKeys, { target }), { bots: [target] });
  const said = { messages: [{ id: "m", role: "assistant", text: "hi", at: 1 }] as unknown as Bot["messages"] };
  for (const key of ["find", "copy", "download"]) {
    expect(keys(READ), key).toContain(key);
    expect(keys(bot({ yourAccess: "view", ...said })), key).toContain(key);
    expect(keys(UNREAD), key).not.toContain(key);
    expect(keys(VIEWED), key).not.toContain(key);
  }
});

describe("\"+ New\" automation asked through the chat", () => {
  const vault = bot({ id: "vault", threadId: "vault-main", name: "Vault", settingsOnly: true });
  const box = (bots: Bot[], selectedId: string) => render(createElement(NewAutomation, { onClose: noop, onSetUpYourself: noop }), { bots, selectedId });

  it("lists and pre-picks only bots the person may talk to", () => {
    const html = box([vault, READ], vault.id);
    expect(html).not.toContain("Vault");
    expect(html).not.toContain("data-look=\"select\"");
    expect(html).not.toContain(t("automations.newBox.noBots"));
  });

  it("says there is no bot when the person reads none", () => {
    expect(box([vault], vault.id)).toContain(t("automations.newBox.noBots"));
  });
});

it.each([true, false])("offers nothing about a conversation in the menu of a bot that has none to show (advanced: %s)", (advanced) => {
  mode.advanced = advanced;
  // The server sends no conversation id at all to whoever manages a bot without reading it.
  const managed = bot({ settingsOnly: true, threadId: undefined as unknown as string, tasks: [] });
  const shownFor = (target: Bot) => render(menu(target), { bots: [target] }).toLowerCase();
  const offers = advanced ? ["copy conversation id", "mark as unread", "mark all conversations as read"] : ["copy conversation id", "mark as unread", "view threads"];
  for (const offer of offers) {
    expect(shownFor(READ), offer).toContain(offer);
    expect(shownFor(managed), offer).not.toContain(offer);
  }
  mode.advanced = true;
});
