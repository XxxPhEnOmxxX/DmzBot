// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppState, Bot, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({
  boatState: null as string | null,
  posts: [] as string[],
  looks: 0,
  advanced: true,
  may: true,
  team: false,
  asked: [] as string[],
}));
vi.mock("@/state/api", async (importOriginal) => ({ ...await importOriginal<typeof import("@/state/api")>(), api: async () => ({ items: [{ id: "computer", origin: "none", on: false, can: fixture.may }], requests: [] }) }));
vi.mock("@/lib/studio/asked", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/studio/asked")>(), askStudioNode: (node: string) => fixture.asked.push(node) }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced, setAdvancedMode: () => {} }));
// The owner: starting a cloud computer early is an Admin's shortcut.
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => true }));
vi.mock("./CloudScreenPreview", () => ({
  CloudScreenPreview: () => createElement("div", { "data-live-screen": "" }),
}));
vi.mock("./BrowserPanel", () => ({ BrowserPanel: () => null }));
vi.mock("./CloudBackendPicker", () => ({ CloudBackendPicker: () => null }));
vi.mock("./bot-settings/RoutinesSection", () => ({ RoutinesSection: () => null }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") fixture.posts.push(path.split("?")[0]!);
    if (path.startsWith("/api/bots/scout/computer/provision")) {
      fixture.boatState = "ready";
      return { boxId: "bx_23456789", state: "ready" };
    }
    if (path.startsWith("/api/bots/scout/computer/screenshot")) return { png: "FRAME", format: "jpeg" };
    if (path.startsWith("/api/bots/scout/computer/control")) return { held: false, helpReason: null };
    if (path.startsWith("/api/bots/scout/computer?")) {
      fixture.looks++;
      if (fixture.team) return { surface: "cloud", backend: "box", configured: true, teamComputer: { id: "t1", name: "Sales" }, box: null };
      return { surface: "cloud", backend: "box", configured: true,
        box: fixture.boatState ? { boxId: "bx_23456789", state: fixture.boatState } : null };
    }
    return {};
  },
}));

const { ComputerPanel } = await import("./ComputerPanel");
const { BotEditorStore, initialState } = await import("@/state/store");

const engine = {
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription",
  snapshot: { state: "available", version: "1", authenticated: true },
  models: { default: "m", options: [{ id: "m", label: "M" }] },
  capabilities: { computerMcp: true, browserMcp: true },
} as InstanceInfo;
const makeBot = (patch: Partial<Bot> = {}): Bot => ({
  id: "scout", threadId: "thread", name: "Scout", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: "claude", model: "m" },
  tasks: [{ threadId: "thread", title: "Thread", createdAt: 1, approvalMode: "ask" }],
  ...patch,
}) as unknown as Bot;

let root: Root | null = null;
const dispatch = vi.fn();
const value = (): Parameters<typeof BotEditorStore>[0]["value"] => ({
  state: { ...initialState, instances: [engine], config: { box: { configured: true } } as AppState["config"] } as AppState,
  dispatch,
  flushBotPatches: async () => null,
  refreshInstances: async () => {},
  refreshModels: async () => {},
});
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const open = async (bot: Bot) => {
  if (!root) {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  }
  flushSync(() => root!.render(createElement(BotEditorStore, { value: value(), children: createElement(ComputerPanel, { bot }) })));
  await settle();
};
const text = () => document.body.textContent ?? "";
const button = (label: string) => [...document.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label);

afterEach(() => {
  root?.unmount();
  root = null;
  document.body.innerHTML = "";
  fixture.posts.length = 0;
  fixture.boatState = null;
  fixture.looks = 0;
  fixture.advanced = true;
  fixture.may = true;
  fixture.team = false;
  fixture.asked.length = 0;
  dispatch.mockClear();
  vi.useRealTimers();
});

const connectFirst = "Connect the computer to this bot first.";

describe("Computer panel of a bot with no computer connected", () => {
  it("offers to create nothing, and takes who may connect it to the bot's card", async () => {
    await open(makeBot({ computer: "cloud" }));
    expect(text()).toContain(connectFirst);
    expect(button("Start it now")).toBeUndefined();
    flushSync(() => button("Connect it on the bot's card")!.click());
    expect(fixture.asked).toEqual(["bot:scout"]);
    expect(dispatch).toHaveBeenCalledWith({ type: "showStudio" });
    expect(fixture.posts).toEqual([]);
  });

  it("says who may to a person who may not, with no button for it", async () => {
    fixture.may = false;
    fixture.boatState = "archived";
    await open(makeBot({ computer: "cloud" }));
    expect(text()).toContain(connectFirst);
    expect(text()).toContain("Only who manages this bot, with the trust permission, can connect it.");
    expect(button("Connect it on the bot's card")).toBeUndefined();
    expect(button("Wake it now")).toBeUndefined();
  });

  it("leaves a bot with its group's computer as it was", async () => {
    fixture.team = true;
    await open(makeBot({ computer: "cloud" }));
    expect(text()).not.toContain(connectFirst);
  });

  it("leaves a bot with a computer connected as it was", async () => {
    await open(makeBot({ computer: "cloud", connections: ["computer"] }));
    expect(text()).not.toContain(connectFirst);
    expect(button("Start it now")).toBeDefined();
  });
});
