// @vitest-environment happy-dom
// A room line names the Data result the sender is looking at only while this room's Data panel is open (2026-12-22-07).
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, Group } from "@/state/store";
import { restoreComposerDraft } from "@/lib/drafts";
import { closeRoomPanel, openRoomData, openRoomPanel } from "@/lib/room-panel";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), view: null as unknown }));
const ENGINE = "claude-3f0c2b1e-9d1a-4c55-8a51-0a3a6f1e2b7c";
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, api: (path: string) => (path === "/api/email" ? Promise.resolve({ state: "disconnected" }) : Promise.reject(new Error(`no ${path} here`))), useStore: () => ({
    state: { ...original.initialState, dataView: fixture.view, bots: [scout, analyst, chief], instances: [{
      instanceId: ENGINE, driverKind: "claudeAgent", displayName: "Claude", capabilities: { agentsMcp: true, composioMcp: true },
    }] },
    dispatch: fixture.dispatch,
  }) };
});
vi.mock("@/lib/connected-apps", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/connected-apps")>()),
  preloadConnectedApps: () => Promise.resolve({ authoritative: true, services: { gmail: { connected: true }, slack: { connected: true }, notion: { connected: false } } }),
}));
vi.mock("@/lib/app-catalog-cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/app-catalog-cache")>()),
  loadAppCards: () => Promise.resolve(new Map([["gmail", { slug: "gmail", label: "Gmail", logo: null, domain: null, blurb: "" }]])),
  onAppCatalog: () => () => {},
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
// The model picker in Advanced mode's footer reads a store this file does not build.
vi.mock("./ModelPicker", () => ({ ModelPicker: () => null }));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => true }));
vi.mock("./CallView", () => ({ CallButton: () => null }));
vi.mock("./GroupCallView", () => ({ GroupCallButton: () => null }));

import { Composer } from "./Composer";

const scout: Bot = {
  id: "scout", threadId: "scout-thread", name: "Scout", title: "Support agent", description: "",
  color: "blue", notifications: false, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: ENGINE, model: "fake" },
};
const analyst: Bot = { ...scout, id: "quill-analyst", threadId: "analyst-thread", name: "Quill", title: "Analyst", color: "teal" };
const chief: Bot = { ...scout, id: "quill-chief", threadId: "chief-thread", name: "Quill", title: "", color: "purple", chiefOfStaff: true };
const room: Group = {
  id: "room", threadId: "room-thread", name: "Launch", memberIds: [scout.id, analyst.id, chief.id],
  defaultResponder: { kind: "member", botId: scout.id }, bulletin: "", unread: false, createdAt: 1, setupCompletedAt: 1, messages: [],
};
const quiet: Group = { ...room, id: "quiet", threadId: "quiet-thread" };
const drafts = [`group:${room.id}:${room.threadId}`, `bot:${scout.id}:${scout.threadId}`, `group:${quiet.id}:${quiet.threadId}`];

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  for (const id of drafts) restoreComposerDraft(id, { text: "", attachments: [] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  for (const id of drafts) restoreComposerDraft(id, { text: "", attachments: [] });
  closeRoomPanel();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const input = () => container.querySelector("textarea")!;
function type(draftId: string, text: string) {
  flushSync(() => restoreComposerDraft(draftId, { text, attachments: [] }));
  input().setSelectionRange(text.length, text.length);
  flushSync(() => input().dispatchEvent(new KeyboardEvent("keyup", { key: "a", bubbles: true })));
}
function send() {
  flushSync(() => input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
}
const sent = () => fixture.dispatch.mock.calls.map(([action]) => action).find((action) => action.type === "sendGroup");
const view = { botId: scout.id, threadId: "panel-thread", cardId: "c_1", draftSql: "SELECT 2" };
function write() {
  flushSync(() => root.render(createElement(Composer, { group: room, members: [scout, analyst, chief] })));
  type(drafts[0]!, "group this by month");
  send();
  return sent();
}

describe("the viewed result of a room line", () => {
  beforeEach(() => { fixture.view = view; });

  it("goes with a line written while this room's Data panel shows it", () => {
    openRoomData(room.id, { threadId: "panel-thread" });
    expect(write()).toMatchObject({ dataContext: { botId: scout.id, cardId: "c_1", draftSql: "SELECT 2" } });
  });

  it("stays behind with the panel closed, another room's panel, or a result left from elsewhere", () => {
    expect(write()).not.toHaveProperty("dataContext");
    fixture.dispatch.mockClear();
    openRoomData(quiet.id, { threadId: "panel-thread" });
    expect(write()).not.toHaveProperty("dataContext");
    fixture.dispatch.mockClear();
    openRoomPanel(room.id, null);
    openRoomData(room.id, { threadId: "another-thread", fromPanel: true });
    expect(write()).not.toHaveProperty("dataContext");
  });
});
