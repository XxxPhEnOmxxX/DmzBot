// @vitest-environment happy-dom
// A room's Data panel: only the bots the server lists, each read in the room's conversation, and nothing on failure.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppState, Bot, Group } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), api: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, api: fixture.api, useStore: () => ({ state: { ...original.initialState, bots: fixtureBots } as AppState, dispatch: fixture.dispatch }) };
});
vi.mock("../data/DataPanel", () => ({
  DataPanel: ({ bot, requestedCard }: { bot: Bot; requestedCard?: { id: string } }) =>
    createElement("div", { "data-testid": "panel", "data-bot": bot.id, "data-thread": bot.threadId, "data-card": requestedCard?.id ?? "" }),
}));

const bot = (id: string, name: string) => ({ id, name, threadId: `${id}-own`, messages: [] }) as unknown as Bot;
const fixtureBots = [bot("stock", "Stock"), bot("sales", "Sales"), bot("hidden", "Hidden")];
const room = { id: "r1", threadId: "room-thread", name: "Ops", memberIds: ["stock", "sales", "hidden"], messages: [] } as unknown as Group;

const { RoomDataPanel } = await import("./RoomDataPanel");
const { closeRoomPanel, openRoomData, openRoomPanel, useRoomData, useRoomPanel } = await import("@/lib/room-panel");

let host: HTMLDivElement, root: Root, card: HTMLButtonElement;
const seen = { open: null as string | null, data: null as unknown };
function Probe() {
  seen.open = useRoomPanel();
  seen.data = useRoomData();
  return null;
}
function Harness() {
  const data = useRoomData();
  return [data ? createElement(RoomDataPanel, { key: "data", group: room, data }) : null, createElement(Probe, { key: "probe" })];
}
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((done) => setTimeout(done, 0)); };
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const open = async (request: { botId?: string; cardId?: string } = {}) => {
  flushSync(() => openRoomData("r1", { threadId: room.threadId, ...request }, card));
  await settle();
};

beforeEach(() => {
  fixture.api.mockReset().mockResolvedValue({ bots: ["stock", "sales"] });
  fixture.dispatch.mockReset();
  card = document.body.appendChild(document.createElement("button"));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  flushSync(() => root.render(createElement(Harness)));
});
afterEach(() => {
  flushSync(() => root.unmount());
  closeRoomPanel();
  document.body.innerHTML = "";
});

describe("the room's Data panel", () => {
  it("opens on the card's bot, read in the room's conversation, without selecting anything", async () => {
    await open({ botId: "sales", cardId: "c_2" });
    // The data tab's code loads on first use.
    await vi.waitFor(() => expect($("[data-testid=panel]")).not.toBeNull());
    expect(fixture.api).toHaveBeenCalledWith("/api/groups/r1/data");
    const panel = $("[data-testid=panel]")!;
    expect([panel.dataset.bot, panel.dataset.thread, panel.dataset.card]).toEqual(["sales", "room-thread", "c_2"]);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect([...document.querySelectorAll("option")].map((one) => one.textContent)).toEqual(["Stock", "Sales"]);
  });

  it("switches bot, without carrying the other bot's card", async () => {
    await open({ botId: "sales", cardId: "c_2" });
    const select = $<HTMLSelectElement>("select")!;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "stock");
    flushSync(() => select.dispatchEvent(new Event("change", { bubbles: true })));
    const panel = $("[data-testid=panel]")!;
    expect([panel.dataset.bot, panel.dataset.card]).toEqual(["stock", ""]);
  });

  it("shows no data of a bot the server does not list", async () => {
    await open({ botId: "hidden", cardId: "c_9" });
    expect($("[data-testid=panel]")?.dataset.bot).not.toBe("hidden");
    expect(document.body.textContent).not.toContain("Hidden");
  });

  it("says so when no bot has data, and shows none", async () => {
    fixture.api.mockResolvedValue({ bots: [] });
    await open({ botId: "sales" });
    expect($("[data-testid=panel]")).toBeNull();
    expect($("[data-room-data]")?.textContent).toContain("No bot in this room has data yet.");
  });

  it("shows no data when the list fails, says why, and tries again", async () => {
    fixture.api.mockRejectedValueOnce(new Error("offline"));
    await open({ botId: "sales" });
    expect($("[data-testid=panel]")).toBeNull();
    expect($("[role=alert]")?.textContent).toContain("offline");
    flushSync(() => $<HTMLButtonElement>("[data-room-data-retry]")!.click());
    await settle();
    expect($("[data-testid=panel]")?.dataset.bot).toBe("sales");
  });

  it("closes on Escape and hands focus back to the card", async () => {
    await open({ botId: "sales" });
    flushSync(() => $("[data-room-data]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect([seen.open, seen.data]).toEqual([null, null]);
    expect(document.activeElement).toBe(card);
  });

  it("goes back to the room panel it was opened from", async () => {
    flushSync(() => openRoomPanel("r1", card));
    flushSync(() => openRoomData("r1", { threadId: room.threadId, fromPanel: true }));
    await settle();
    flushSync(() => $<HTMLButtonElement>("[data-room-data-close]")!.click());
    expect([seen.open, seen.data]).toEqual(["r1", null]);
  });
});
