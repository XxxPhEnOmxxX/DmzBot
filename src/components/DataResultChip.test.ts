// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "@/state/store";
import { groupTranscript, isStatusActivity } from "@/lib/activity-runs";
import { activityPreview, failedTurnCause } from "@/lib/failed-turn";
import { roomActivityVisible } from "@/lib/room-activity";

const dispatch = vi.fn();
const store = vi.hoisted(() => ({ state: { bots: [{ id: "bot" }], dataSheets: {} as Record<string, unknown>, dataScopes: { "thread-1": "member", "thread-2": "member", "room-thread": "room:r" } as Record<string, string> } }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: store.state, dispatch }) }));
vi.mock("./data/DataChart", () => ({
  DataChart: (props: { botId: string; threadId: string; cardId: string; spec: unknown; inline?: boolean }) =>
    createElement("div", { "data-testid": "data-chart", "data-card": props.cardId, "data-thread": props.threadId, "data-inline": String(props.inline), "data-spec": JSON.stringify(props.spec) }),
}));
import { DataResultChip } from "./DataResultChip";
import * as roomPanel from "@/lib/room-panel";

const message: Message = { id: "receipt", at: 1, role: "bot", kind: "activity", tool: { name: "data_show", ok: true },
  dataResult: { botId: "bot", cardId: "c_1", title: "Revenue", kind: "chart" } };
const stackedBar = { mark: { type: "bar", orient: "vertical" }, encoding: { x: { field: "x" }, x2: { field: "x2" }, y: { field: "y" }, color: { field: "color" } } };
const chartCard = (id: string, extra: Record<string, unknown> = {}) => ({
  id, kind: "chart", title: "Weekly revenue by plan", sql: "SELECT 1", result: "r_1", rowCount: 24, status: "ready", vegaLite: stackedBar,
  by: "bot", createdAt: "2026-10-27T00:00:00Z", updatedAt: "2026-10-27T00:00:00Z", ...extra,
});
const sheet = (botId: string, cards: unknown[]) => ({ version: 1, botId, cards, sources: [], updatedAt: "2026-10-27T00:00:00Z" });
const receipt = (botId: string, cardId: string, kind: "chart" | "table" = "chart", sql?: string): Message =>
  ({ ...message, id: `${botId}:${cardId}`, dataResult: { botId, cardId, title: "Weekly revenue by plan", kind, ...(sql ? { sql } : {}) } });
function mount(...messages: Message[]) {
  const container = document.createElement("div");
  const root = createRoot(container);
  flushSync(() => root.render(messages.map((entry) => createElement(DataResultChip, { key: entry.id, message: entry, threadId: "thread-1" }))));
  return { container, rerender: () => flushSync(() => root.render(messages.map((entry) => createElement(DataResultChip, { key: entry.id, message: entry, threadId: "thread-1" })))), unmount: () => root.unmount() };
}

describe("a chart result in the chat", () => {
  it("draws the chart in the message itself, with its SQL hidden until the title is tapped", () => {
    dispatch.mockClear();
    store.state.bots = [{ id: "bot" }, { id: "inline" }];
    store.state.dataSheets = { "inline member": sheet("inline", [chartCard("c_7")]) };
    const sql = "SELECT date_trunc('week', date) AS week, plan, sum(revenue_usd) AS revenue FROM signups GROUP BY ALL";
    const { container, unmount } = mount(receipt("inline", "c_7", "chart", sql));
    try {
      const chart = container.querySelector<HTMLElement>("[data-testid=inline-data-chart] [data-testid=data-chart]");
      expect(chart, "the chart is in the message").not.toBeNull();
      expect(chart!.dataset.card).toBe("c_7");
      expect(chart!.dataset.inline).toBe("true");
      expect(JSON.parse(chart!.dataset.spec!)).toEqual(stackedBar);
      expect(container.querySelector("[data-testid=inline-data-chart]")!.getAttribute("aria-label")).toBe("Weekly revenue by plan");
      expect(container.querySelector("pre"), "no SQL until asked").toBeNull();
      expect(container.textContent).not.toContain("SELECT");
      const title = container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
      flushSync(() => title.click());
      expect(container.querySelector("pre code")!.textContent).toBe(sql);
      expect(container.querySelector("[data-testid=data-chart]")).not.toBeNull();
      expect(dispatch).not.toHaveBeenCalled();
    } finally { unmount(); }
  });

  it("loads the bot's sheet once for every receipt that needs it, and waits in place", () => {
    dispatch.mockClear();
    store.state.bots = [{ id: "loading-bot" }];
    store.state.dataSheets = {};
    const { container, unmount } = mount(receipt("loading-bot", "c_1"), receipt("loading-bot", "c_2"));
    try {
      expect(dispatch.mock.calls.map(([action]) => [action.type, action.botId, action.threadId])).toEqual([["loadDataSheet", "loading-bot", "thread-1"]]);
      expect(container.querySelectorAll("[data-testid=inline-data-chart] [role=status]")).toHaveLength(2);
    } finally { unmount(); }
  });

  it("shows only the receipt for a table, a chart that is gone, a failed one or a sheet that cannot be read", () => {
    dispatch.mockClear();
    store.state.bots = [{ id: "plain" }];
    store.state.dataSheets = { "plain member": sheet("plain", [chartCard("c_failed", { status: "failed" }), { ...chartCard("c_table"), kind: "table", vegaLite: undefined }]) };
    const { container, unmount } = mount(receipt("plain", "c_table", "table"), receipt("plain", "c_gone"), receipt("plain", "c_failed"));
    try {
      expect(container.querySelectorAll("[data-data-result]")).toHaveLength(3);
      expect(container.querySelector("[data-testid=inline-data-chart]")).toBeNull();
      expect(dispatch).not.toHaveBeenCalled();
    } finally { unmount(); }
    store.state.bots = [{ id: "unreadable" }];
    store.state.dataSheets = {};
    dispatch.mockImplementationOnce((action: { onError: (message: string) => void }) => action.onError("Data tools are unavailable"));
    const failed = mount(receipt("unreadable", "c_1"));
    try {
      failed.rerender();
      expect(failed.container.querySelector("[data-testid=inline-data-chart]")).toBeNull();
      expect(failed.container.textContent).toContain("Weekly revenue by plan");
    } finally { failed.unmount(); }
  });
});

describe("a result in its own conversation", () => {
  const draw = (...rows: Array<{ message: Message; threadId: string; roomId?: string }>) => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const render = () => flushSync(() => root.render(rows.map((row) => createElement(DataResultChip, { key: `${row.threadId}:${row.message.id}`, ...row }))));
    render();
    return { container, render, unmount: () => root.unmount() };
  };

  it("draws the chart of the message's conversation, not of the bot's other one with the same id", () => {
    store.state.bots = [{ id: "two" }];
    store.state.dataSheets = { "two member": sheet("two", [chartCard("c_1", { title: "Mine" })]), "two room:r": sheet("two", [chartCard("c_1", { status: "failed" })]) };
    const { container, unmount } = draw({ message: receipt("two", "c_1"), threadId: "thread-1" }, { message: receipt("two", "c_1"), threadId: "room-thread", roomId: "r" });
    try {
      const charts = [...container.querySelectorAll<HTMLElement>("[data-testid=data-chart]")];
      expect(charts.map((chart) => chart.dataset.thread)).toEqual(["thread-1"]);
    } finally { unmount(); }
  });

  it("a sheet that fails to load in one conversation still loads in another", () => {
    dispatch.mockClear();
    store.state.bots = [{ id: "split" }];
    store.state.dataSheets = {};
    dispatch.mockImplementationOnce((action: { onError: (message: string) => void }) => action.onError("no"));
    const { container, render, unmount } = draw({ message: receipt("split", "c_1"), threadId: "thread-1" }, { message: receipt("split", "c_2"), threadId: "room-thread", roomId: "r" });
    try {
      render();
      expect(dispatch.mock.calls.map(([action]) => action.threadId)).toEqual(["thread-1", "room-thread"]);
      expect([...container.querySelectorAll("[data-data-result]")].map((row) => Boolean(row.querySelector("[data-testid=inline-data-chart]")))).toEqual([false, true]);
    } finally { unmount(); }
  });

  it("in a room keeps the title, the SQL and the chart, and offers the room's Data panel", () => {
    store.state.bots = [{ id: "bot" }];
    store.state.dataSheets = { "bot room:r": sheet("bot", [chartCard("c_1")]) };
    const { container, unmount } = draw({ message: receipt("bot", "c_1", "chart", "SELECT 1"), threadId: "room-thread", roomId: "r" });
    try {
      expect(container.textContent).toContain("Weekly revenue by plan");
      expect(container.textContent).toContain("Open in Data");
      expect(container.querySelector<HTMLElement>("[data-testid=data-chart]")!.dataset.thread).toBe("room-thread");
      flushSync(() => container.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
      expect(container.querySelector("pre code")!.textContent).toBe("SELECT 1");
      expect(container.querySelectorAll("button")).toHaveLength(2);
    } finally { unmount(); }
  });
});

describe("Data result receipt", () => {
  beforeEach(() => {
    store.state.bots = [{ id: "bot" }];
    store.state.dataSheets = { "bot member": sheet("bot", [chartCard("c_1")]) };
  });

  it("expands only the recorded SQL without opening the viewer", () => {
    dispatch.mockClear();
    const container = document.createElement("div");
    const root = createRoot(container);
    const sql = "SELECT region, sum(revenue) AS revenue FROM orders GROUP BY region";
    try {
      flushSync(() => root.render(createElement(DataResultChip, { threadId: "thread-1", message: { ...message, dataResult: { ...message.dataResult!, sql } } })));
      const disclosure = container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
      expect(disclosure.getAttribute("aria-expanded")).toBe("false");
      expect(container.querySelector("pre")).toBeNull();
      flushSync(() => disclosure.click());
      expect(disclosure.getAttribute("aria-expanded")).toBe("true");
      expect(container.querySelector("pre code")!.textContent).toBe(sql);
      expect(container.querySelector("pre")!.parentElement!.id).toBe(disclosure.getAttribute("aria-controls"));
      expect(dispatch).not.toHaveBeenCalled();
      container.querySelector<HTMLButtonElement>("button:not([aria-expanded])")!.click();
      expect(dispatch).toHaveBeenCalledWith({ type: "openDataResult", botId: "bot", cardId: "c_1" });
      flushSync(() => disclosure.click());
      expect(container.querySelector("pre")).toBeNull();
    } finally { root.unmount(); }
  });

  it("opens the exact result, and a table result draws nothing in the chat", () => {
    store.state.bots = [{ id: "bot" }];
    const message: Message = { ...receipt("bot", "c_1", "table"), dataResult: { botId: "bot", cardId: "c_1", title: "Revenue", kind: "table" } };
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      flushSync(() => root.render(createElement(DataResultChip, { message, threadId: "thread-1" })));
      expect(container.textContent).toContain("Revenue");
      expect(container.textContent).toContain("Open in Data");
      expect(container.querySelector("button[aria-expanded]")).toBeNull();
      container.querySelector("button")!.click();
      expect(dispatch).toHaveBeenCalledWith({ type: "openDataResult", botId: "bot", cardId: "c_1" });
      expect(container.querySelector("canvas,table,iframe")).toBeNull();
      flushSync(() => root.render(createElement(DataResultChip, { threadId: "thread-1", message: { ...message, dataResult: { ...message.dataResult!, botId: "deleted" } } })));
      expect(container.querySelector("button")!.disabled).toBe(true);
    } finally { root.unmount(); }
  });

  it("is never read as a status row, a failed turn or a bare tool name, whatever the result is called", () => {
    const titled = (title: string): Message => ({ ...message, dataResult: { ...message.dataResult!, title } });
    for (const title of ["notice: revenue by region", "error: rows with no region", "stopped: deliveries", "recovery: Q3"]) {
      const receipt = titled(title);
      expect(isStatusActivity(receipt)).toBe(false);
      expect(failedTurnCause(receipt.tool!.name)).toBeNull();
      expect(activityPreview(receipt.tool!, undefined, receipt.dataResult)).toBe(title);
      const container = document.createElement("div");
      const root = createRoot(container);
      try {
        flushSync(() => root.render(createElement(DataResultChip, { message: receipt, threadId: "thread-1" })));
        expect(container.querySelector("[data-data-result='c_1']")!.textContent).toContain(title);
        expect(container.querySelector("[role=status]")).toBeNull();
      } finally { root.unmount(); }
    }
    expect(activityPreview({ name: "Read file", ok: true }, undefined)).toBe("Read file");
  });

  it("stays visible with tool calls hidden and outside folded tool runs", () => {
    expect(roomActivityVisible(message, false)).toBe(true);
    const ordinary = { ...message, dataResult: undefined };
    const grouped = groupTranscript([{ ...ordinary, id: "a" }, { ...ordinary, id: "b" }, message]);
    expect(grouped.map((item) => item.kind)).toEqual(["run", "message"]);
  });
});

describe("a result in a room", () => {
  it("opens in the room's Data panel, without selecting a conversation", () => {
    dispatch.mockClear();
    store.state.bots = [{ id: "bot" }];
    const opened = vi.spyOn(roomPanel, "openRoomData").mockImplementation(() => {});
    const container = document.createElement("div");
    const root = createRoot(container);
    flushSync(() => root.render(createElement(DataResultChip, { message: receipt("bot", "c_1", "table"), threadId: "room-thread", roomId: "r1" })));
    const button = [...container.querySelectorAll("button")].find((one) => one.textContent?.includes("Open in Data"))!;
    flushSync(() => button.click());
    expect(opened).toHaveBeenCalledWith("r1", { threadId: "room-thread", botId: "bot", cardId: "c_1" }, button);
    expect(dispatch.mock.calls.map(([action]) => action.type)).not.toContain("openDataResult");
    expect(dispatch.mock.calls.map(([action]) => action.type)).not.toContain("select");
    // A card inside a thread opened beside the room keeps that thread open, so focus has a card to go back to.
    expect(dispatch).not.toHaveBeenCalled();
    opened.mockRestore();
    root.unmount();
  });
});
