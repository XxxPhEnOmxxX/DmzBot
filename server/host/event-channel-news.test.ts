import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { addServerLinePacks } from "../server-lines.ts";
import { createChannelNews } from "./event-channel-news.ts";

const HOUR = 3_600_000;
addServerLinePacks({ xx: { "server.eventChannels.title": "Canal {name}" } });
beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 12), toFake: ["Date"] }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function world() {
  const inbox: { to: string; title: string; text: string; from: { name: string; botId?: string } }[] = [];
  const at = { active: true, language: "en" as string | undefined, broken: false };
  const tell = createChannelNews({
    channel: (id) => (id === "gone" ? null : { name: `Orders ${id}`, author: "p_author" }), botName: (id) => (id === "a" ? "Ana" : null),
    isActive: () => at.active, language: () => at.language,
    deliver: (to, { title, text, from }) => { if (at.broken) throw new Error("palavra-sintetica"); inbox.push({ to, title, text, from }); },
  });
  return Object.assign(at, { inbox, tell, held: (why: "per-minute" | "per-day" | "per-subject", count = 1, channel = "1") => { tell({ channel, type: "held", why, count }); } });
}

describe("what the author of an entry channel hears", () => {
  it("names the channel and what happened, in their language", () => {
    const one = world();
    one.held("per-minute", 3);
    one.held("per-day");
    one.held("per-subject");
    expect(one.inbox.map(({ to, title }) => [to, title])).toEqual(Array(3).fill(["p_author", "Entry channel: Orders 1"]));
    // A line of the inbox shows its text, not the notification's title.
    for (const { text } of one.inbox) expect(text).toMatch(/^Orders 1: /);
    expect(one.inbox[0]!.text).toContain("3");
    expect(new Set(one.inbox.map(({ text }) => text)).size).toBe(3);
    one.language = "xx";
    one.held("per-day", 1, "2");
    expect(one.inbox.at(-1)!.title).toBe("Canal Orders 2");
  });

  it("hears of a limit once a day, or once an hour for the one by the minute, with all it held in between", () => {
    const one = world(), counts = () => one.inbox.splice(0).map(({ text }) => Number(/\d+/.exec(text.replace(/^Orders \d: /, ""))![0]));
    for (const [why, every] of [["per-minute", HOUR], ["per-day", 24 * HOUR], ["per-subject", 24 * HOUR]] as const) {
      one.held(why, 7);
      one.held(why, 2);
      vi.advanceTimersByTime(every - 1);
      one.held(why, 3);
      expect(counts()).toEqual([7]);
      vi.advanceTimersByTime(1);
      one.held(why, 4);
      expect(counts()).toEqual([9]);
      one.held(why, 1, "2");
      expect(counts()).toEqual([1]);
    }
  });

  it("hears of subjects with no free bot, and of those nobody will be woken for, once an hour with all in between", () => {
    const one = world();
    for (const type of ["waiting", "crowded"] as const) {
      one.tell({ channel: "1", type, count: 7 });
      one.tell({ channel: "1", type, count: 2 });
      vi.advanceTimersByTime(HOUR);
      one.tell({ channel: "1", type, count: 3 });
      expect(one.inbox.splice(0).map(({ text }) => Number(/\d+/.exec(text.replace("Orders 1: ", ""))![0])), type).toEqual(type === "waiting" ? [7, 3] : [7, 5]);
    }
  });

  it("hears the names of the bots that joined a team, and nothing of one that is gone", () => {
    const one = world();
    one.tell({ channel: "1", type: "joined", slot: "north-team", bots: ["a", "gone"] });
    one.tell({ channel: "1", type: "joined", slot: "north-team", bots: ["gone"] });
    expect(one.inbox.map(({ text }) => [text.includes("Ana"), text.includes("north-team")])).toEqual([[true, true]]);
  });

  it("hears, when it is on again, how many were woken and how many were not", () => {
    const one = world();
    one.tell({ channel: "1", type: "missed", woken: 2, left: 0 });
    one.tell({ channel: "1", type: "missed", woken: 0, left: 5 });
    one.tell({ channel: "1", type: "missed", woken: 2, left: 5 });
    const [woken, left, both] = one.inbox.map(({ text }) => text);
    expect(woken).toMatch(/2/);
    expect(left).toMatch(/5/);
    expect(both).toBe(`${woken} ${left!.replace("Orders 1: ", "")}`);
  });

  it("hears of turns that failed once a day, with which bot and how many", () => {
    const one = world(), fail = () => { one.tell({ channel: "1", type: "failed", bot: "a" }); };
    fail(); fail(); fail();
    expect(one.inbox).toMatchObject([{ text: expect.stringMatching(/^Orders 1: .*1.*Ana|^Orders 1: .*Ana.*1/), from: { name: "Ana", botId: "a" } }]);
    vi.advanceTimersByTime(24 * HOUR);
    fail();
    expect(one.inbox).toHaveLength(2);
    expect(one.inbox[1]!.text).toContain("3");
  });

  it("hears which bot is stopped waiting on a person", () => {
    const one = world();
    one.tell({ channel: "1", type: "stalled", bot: "a", thread: "t" });
    expect(one.inbox).toMatchObject([{ text: expect.stringContaining("Ana"), from: { name: "Ana", botId: "a" } }]);
    one.tell({ channel: "1", type: "stalled", bot: "a", thread: "t", tool: "orders: save" });
    expect(one.inbox[1]!.text).toContain("orders: save");
    expect(one.inbox[0]!.text).not.toContain("{tool}");
  });

  it("hears that its system cannot be read once a day, and always when that paused it", () => {
    const one = world(), failing = (paused: boolean, why: "unreachable" | "denied" = "unreachable") => { one.tell({ channel: "1", type: "poll-failing", why, paused }); };
    failing(false);
    failing(false);
    expect(one.inbox).toHaveLength(1);
    failing(true);
    failing(true, "denied");
    failing(true);
    expect(new Set(one.inbox.map(({ text }) => text)).size).toBe(3);
    expect(one.inbox).toHaveLength(4);
    vi.advanceTimersByTime(24 * HOUR);
    failing(false);
    expect(one.inbox).toHaveLength(5);
  });

  it("hears once a day of the rounds that were skipped, with all of them", () => {
    const one = world(), counts = () => one.inbox.splice(0).map(({ text }) => Number(/\d+/.exec(text.replace(/^Orders \d: /, ""))![0]));
    for (const rounds of [2, 3, 4]) one.tell({ channel: "1", type: "poll-late", rounds });
    expect(counts()).toEqual([2]);
    vi.advanceTimersByTime(24 * HOUR);
    one.tell({ channel: "1", type: "poll-late", rounds: 1 });
    expect(counts()).toEqual([8]);
  });

  it("hears nothing once gone, and a failed delivery stops nobody and logs no text", () => {
    const one = world(), logged = vi.spyOn(console, "error").mockImplementation(() => {});
    one.tell({ channel: "gone", type: "missed", woken: 1, left: 0 });
    one.active = false;
    one.held("per-day");
    expect(one.inbox).toEqual([]);
    one.active = one.broken = true;
    one.tell({ channel: "1", type: "missed", woken: 1, left: 0 });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("palavra");
  });
});

it("tells the former author, and nobody else, that a channel changed hands", () => {
  const one = world();
  one.tell({ channel: "1", type: "taken", previous: "p_former" });
  expect(one.inbox).toMatchObject([{ to: "p_former", title: "Entry channel: Orders 1" }]);
});

it("tells the author that a channel stays paused for what it lacks", () => {
  const one = world();
  one.tell({ channel: "1", type: "not-ready" });
  expect(one.inbox).toMatchObject([{ to: "p_author" }]);
});

it("tells the author each time a question was withdrawn that no rule took on, from the bot that asked", () => {
  const one = world();
  for (const bot of ["a", "a", "gone"]) one.tell({ channel: "1", type: "unanswered", bot, thread: "t" });
  expect(one.inbox.map(({ to, from, text }) => [to, from.botId, text.includes("Ana")])).toEqual([["p_author", "a", true], ["p_author", "a", true]]);
});
