import { expect, it } from "vitest";

import type { PollFailure } from "../../server/event-channels/poll-failed";
import type { ChannelView, ReadinessCode } from "../../shared/event-channel-view";
import { channelNotes, channelStatus, channelWho, lackText, lastEventLine, serverText, whyText } from "./event-channels";
import { setLocale } from "./i18n";

const NOW = new Date(2026, 11, 23, 15, 0).getTime(), HOUR = 3_600_000;
const channel = (over: Partial<ChannelView> = {}): ChannelView => ({
  id: "ch_1", name: "Orders", revision: 3, state: "on", pausedReason: null, wasOn: true, collecting: false, canChange: true, canRead: true, log: true,
  source: { mode: "webhook" }, slots: [{ slot: "main", bots: ["b1"] }], last: null, day: { woke: 0, wouldWake: 0, ignored: 0, held: 0, heldWhy: null },
  refused: null, sample: null, missed: null, requests: [], ...over,
});
const noteIds = (over: Partial<ChannelView>) => channelNotes(channel(over), NOW).map(({ id }) => id);

it.each([
  [{ state: "on" }, "working", "On"],
  [{ state: "watching" }, "working", "Only watching"],
  [{ state: "draft", collecting: true }, "working", "Collecting a sample"],
  [{ state: "draft" }, "paused", "Not on yet"],
  [{ state: "paused" }, "paused", "Paused"],
] as const)("%o reads as %s, %s", (over, state, word) => {
  expect(channelStatus(channel(over))).toEqual({ state, word, reason: null });
});

it.each(["key-lost", "poll-failing", "author-inactive", "author-lacks-permission", "author-lacks-access", "no-author"] as const)("a channel paused for %s needs a person and says why", (pausedReason) => {
  const status = channelStatus(channel({ state: "paused", pausedReason }));
  expect(status.state).toBe("needs-you");
  expect(status.reason).toMatch(/\w{3,}/);
  expect(status.reason).not.toContain(pausedReason);
});

it("a bot's request that waits for an answer comes before the channel's own state", () => {
  const status = channelStatus(channel({ requests: [{ id: "cr_1", at: NOW, bot: "b1", thread: "t1" }] }));
  expect(status).toEqual({ state: "needs-you", word: "Needs you", reason: "A bot asked for a change." });
});

it("says who it wakes, and that a slot has nobody", () => {
  const name = (id: string) => ({ b1: "Ana", b2: "Bia" })[id] ?? "?";
  expect(channelWho(channel({ slots: [{ slot: "north", bots: ["b1"] }, { slot: "south", bots: ["b2"] }] }), name)).toBe("Wakes Ana and Bia");
  expect(channelWho(channel({ slots: [{ slot: "main", team: "t_1", name: "Support" }] }), name)).toBe("Wakes Support");
  expect(channelWho(channel({ slots: [{ slot: "main" }] }), name)).toBe("Nobody to wake yet");
});

it("tells the last event apart by what came of it", () => {
  const at = NOW - HOUR, line = (effect: NonNullable<ChannelView["last"]>["effect"], why: string | null = null) => lastEventLine(channel({ last: { at, effect, why } }), NOW);
  expect(lastEventLine(channel(), NOW)).toBe("No events yet");
  expect(line("sent")).toMatch(/^last event: today .+, woke a bot$/);
  expect(line("would-wake")).toMatch(/, would have woken a bot$/);
  expect(line("ignored", "no-case")).toMatch(/, nothing to do$/);
  // The log is for the advanced view alone, and a failed read needs its reason to be fixed.
  expect(line("poll-failed", "denied")).toMatch(/, couldn't read the system: the system refused the access$/);
  expect(line("poll-failed", "not-known-yet")).toMatch(/, couldn't read the system$/);
  expect(lastEventLine(channel({ state: "draft" }), NOW)).toBeNull();
  expect(lastEventLine(channel({ state: "draft", collecting: true, sample: { since: at, events: 7 } }), NOW)).toBeNull();
  expect(lastEventLine(channel({ log: false, day: null }), NOW)).toBe("Keeps no log");
});

it("a note appears only when there is something to say", () => {
  expect(noteIds({})).toEqual([]);
  expect(noteIds({ day: { woke: 40, wouldWake: 0, ignored: 0, held: 3, heldWhy: "per-day" } })).toEqual(["held"]);
  expect(noteIds({ refused: { count: 4, lastAt: NOW } })).toEqual(["refused"]);
  expect(noteIds({ missed: { subjects: 2, events: 5, since: NOW - HOUR } })).toEqual(["missed"]);
  expect(noteIds({ state: "draft", collecting: true, sample: { since: NOW - 2 * HOUR, events: 7 } })).toEqual(["sample"]);
});

it("the sample note says how old the sample is and how many events it saw", () => {
  const [note] = channelNotes(channel({ state: "draft", collecting: true, sample: { since: NOW - 2 * HOUR, events: 7 } }), NOW);
  expect(note?.text).toBe("Sample collected 2 hours ago, from 7 events");
});

it("has words for all that can be missing to turn a channel on", () => {
  const every: Record<ReadinessCode, true> = {
    "no-secret": true, "no-call-secret": true, "author-inactive": true, "author-lacks-permission": true, "slot-empty": true, "slot-group": true, "bot-off": true, "bot-personal": true,
    "author-lacks-access": true, "owner-gone": true, "author-lacks-group": true, "need-missing": true, "need-asks": true, "author-lacks-trust": true,
  };
  for (const code of Object.keys(every) as ReadinessCode[]) expect(lackText({ code, slot: "main" }, () => "Ana"), code).not.toBe("Something in “main” isn't ready.");
});

it.each([
  ["en", { label: "eventChannel.nodes.wake" }, "Choose a bot for “Wake a bot”."],
  ["pt-br", { label: "eventChannel.nodes.wake" }, "Escolha um bot para “Acordar um bot”."],
  ["en", { label: "eventChannel.nodes.wake", name: "Call the team" }, "Choose a bot for “Call the team”."],
  ["en", { label: "eventChannel.nodes.wake", value: "north" }, "Choose a bot for “Wake a bot: north”."],
  ["en", { label: "eventChannel.nodes.later" }, "Choose a bot for “bot”."],
])("names in %s the step of what is missing as the person reads it: %o", (locale, step, words) => {
  setLocale(locale);
  try { expect(lackText({ code: "slot-empty", slot: "bot", step }, () => "Ana")).toBe(words); } finally { setLocale("en"); }
});

it.each([
  ["en", "loosen", "At step Decide, the way out “status is one of closed, canceled and assignee is filled in” protects less."],
  ["pt-br", "loosen", "No passo Decidir, a saída “status é um destes closed, canceled e assignee está preenchido” protege menos."],
  ["en", "destination", "At step Decide, the way out “status is one of closed, canceled and assignee is filled in” now leads to another destination."],
  ["pt-br", "destination", "No passo Decidir, a saída “status é um destes closed, canceled e assignee está preenchido” agora leva a outro destino."],
])("says in %s the way out of a phrase by its rules, as the board does: %s", (locale, which, words) => {
  const way = [{ field: "status", is: "eventChannel.operators.in", value: "closed, canceled" }, { field: "assignee", is: "eventChannel.operators.filled", value: "" }];
  setLocale(locale);
  try { expect(serverText({ key: `eventChannel.card.case.${which}.way`, labels: { node: "eventChannel.nodes.decide" }, rules: { way } })).toBe(words); } finally { setLocale("en"); }
});

it("still reads a phrase written before it had rules, and one with an operator of a newer server", () => {
  expect(serverText({ key: "eventChannel.card.case.loosen", values: { name: "taken" }, labels: { node: "eventChannel.nodes.decide" } })).toBe("Step Decide protects less.");
  expect(serverText({ key: "eventChannel.card.case.changed.name", values: { name: "done" }, labels: { node: "eventChannel.nodes.decide", option: "eventChannel.nodes.decide.option.cases" } })).toBe("At step Decide, “Rules” changes: done.");
  expect(serverText({ key: "eventChannel.card.case.loosen.way", labels: { node: "eventChannel.nodes.decide" }, rules: { way: [{ field: "status", is: "eventChannel.operators.later", value: "new" }] } })).toBe("At step Decide, the way out “status new” protects less.");
});

/** Typed whole, so a new reason of the server's asks for its words here. */
const FAILURES: Record<PollFailure, true> = {
  "call-not-available": true, "not-allowed": true, "no-bot": true, "call-refused": true, "script-failed": true, "only-reads": true, "no-secret": true, "secret-in-clear": true, "blocked-address": true, unreachable: true, timeout: true,
  status: true, busy: true, denied: true, "too-large": true, "not-json": true, "page-not-sent": true, "page-elsewhere": true, "same-page": true, "too-many-pages": true, "no-items": true, "too-many-items": true,
  "no-key": true, "same-key": true, cursor: true, internal: true,
};

it("says why the system could not be read, each reason in words of its own", () => {
  const words = Object.keys(FAILURES).map((why) => whyText(why, "poll-failed"));
  for (const one of words) expect(one).toMatch(/\w{3,}/);
  expect(new Set(words).size).toBe(words.length);
  expect(whyText("not-known-yet", "poll-failed")).toBeNull();
  // The same code of an event keeps its own meaning.
  expect(whyText("no-items", "poll-failed")).not.toBe(whyText("no-items", "ignored"));
  expect(whyText("no-items", "ignored")).toBe("empty list");
});
