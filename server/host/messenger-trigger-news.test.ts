import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createTriggerNews } from "./messenger-trigger-news.ts";
import type { TriggerNotice } from "./messenger-trigger.ts";

beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const DAY = 86_400_000;

function setup() {
  const sent: { to: string; title: string; text: string; from: { name: string; botId?: string } }[] = [], active = new Set(["ana"]);
  const tell = createTriggerNews({ deliver: (to, delivery) => { sent.push({ to, ...delivery }); }, language: () => "en", isActive: (key) => active.has(key), botName: (id) => (id === "quotes" ? "Quotes" : null) });
  const news = (more: Partial<TriggerNotice> = {}): void => tell({ type: "failed", trigger: "a", name: "Leaks", bot: "quotes", person: "ana", ...more });
  return { sent, active, news };
}

it("tells who answers for a trigger that its work failed, once a day for each, with how many since", () => {
  const { sent, news } = setup();
  news(); news(); news(); news({ trigger: "b", name: "Fell" });
  expect(sent).toEqual([
    expect.objectContaining({ to: "ana", title: "Channel trigger: Leaks", text: "Works that failed: 1. The conversation of the latest shows why.", from: { name: "Quotes", botId: "quotes" } }),
    expect.objectContaining({ title: "Channel trigger: Fell" }),
  ]);
  vi.advanceTimersByTime(DAY);
  news();
  expect(sent.at(-1)!.text).toContain("Works that failed: 3.");
});

it("tells them that some were not kept, whatever was told of failures, and nobody who left", () => {
  const { sent, news, active } = setup();
  news(); news({ type: "dropped" });
  expect(sent.at(-1)).toMatchObject({ from: { name: "DmzBot" }, text: "It fired more often than its limits allow. What came past them was only counted." });
  active.clear();
  news({ trigger: "c" });
  expect(sent).toHaveLength(2);
});

it("never throws, and logs no name", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const tell = createTriggerNews({ deliver: () => { throw new Error("PLANTED"); }, language: () => "en", isActive: () => true, botName: () => null });
  tell({ type: "failed", trigger: "a", name: "Leaks", bot: "x", person: "ana" });
  expect(JSON.stringify(logged.mock.calls)).not.toMatch(/PLANTED|Leaks/);
  expect(logged).toHaveBeenCalledOnce();
});
