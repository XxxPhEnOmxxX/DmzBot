import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, Message } from "@/state/store";
import type { BotState } from "./bot-state";
import { createHappenings, handedTo, happeningOf, newestReply, QUIET_AFTER_CONNECTING_MS, shownBalloons, type Happening } from "./happenings";

const at = { botId: "payables", now: 1_000 };

describe("happeningOf", () => {
  it.each([
    ["thinking", "writing", {}, "writing", null, undefined],
    ["writing", "ready", { reply: "Tudo conferido." }, "reply", 6_000, "Tudo conferido."],
    ["writing", "done", { reply: "Tudo conferido." }, "reply", 6_000, "Tudo conferido."],
    ["working", "done", {}, "done", 4_000, undefined],
    ["working", "needs-you", {}, "needs-you", null, undefined],
    ["working", "working", { handed: "Fiscal" }, "handed", 4_000, "Fiscal"],
    ["working", "waiting-bot", { handed: "Fiscal" }, "handed", 4_000, "Fiscal"],
    ["working", "failed", {}, "failed", null, undefined],
  ] as const)("%s → %s", (before, after, context, kind, lasts, text) => {
    expect(happeningOf(before, after, { ...at, ...context })).toEqual({ botId: "payables", kind, at: 1_000, until: lasts === null ? null : 1_000 + lasts, ...(text !== undefined && { text }) });
  });

  it.each<[BotState, BotState]>([["ready", "ready"], ["ready", "thinking"], ["thinking", "working"], ["working", "waiting-bot"], ["working", "ready"], ["done", "ready"], ["ready", "paused"], ["paused", "ready"], ["needs-you", "needs-you"], ["failed", "failed"]])("%s → %s says nothing", (before, after) => {
    expect(happeningOf(before, after, at)).toBeNull();
  });

  it("asks nothing of someone who already has the conversation open", () => {
    expect(happeningOf("working", "needs-you", { ...at, open: true })).toBeNull();
    expect(happeningOf("working", "failed", { ...at, open: true })).toBeNull();
    expect(happeningOf("writing", "ready", { ...at, open: true, reply: "Pronto." })?.kind).toBe("reply");
  });
});

describe("shownBalloons", () => {
  const of = (botId: string, kind: Happening["kind"], when = 1): Happening => ({ botId, kind, at: when, until: null });
  const all = [of("a", "done", 9), of("b", "writing", 8), of("c", "reply"), of("d", "failed"), of("e", "needs-you")];

  it("shows three at most: who needs the person, errors, replies, the rest", () => {
    expect(shownBalloons(all, new Set("abcde")).map((one) => one.botId)).toEqual(["e", "d", "c"]);
    expect(shownBalloons(all.slice(0, 4), new Set("abcd")).map((one) => one.botId)).toEqual(["d", "c", "a"]);
  });

  it("counts only the bots in view, and prefers the newest among equals", () => {
    expect(shownBalloons(all, new Set("ab")).map((one) => one.botId)).toEqual(["a", "b"]);
    expect(shownBalloons([of("a", "reply", 1), of("b", "reply", 5), of("c", "reply", 3)], new Set("abc"), 2).map((one) => one.botId)).toEqual(["b", "c"]);
  });
});

describe("createHappenings", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const kinds = (happenings: ReturnType<typeof createHappenings>) => happenings.get().map(({ botId, kind }) => `${botId}:${kind}`);
  /** One that has been connected for a while. */
  function settled() {
    const happenings = createHappenings();
    happenings.connected(true);
    vi.advanceTimersByTime(QUIET_AFTER_CONNECTING_MS);
    return happenings;
  }

  it("says nothing of how it found things", () => {
    const happenings = settled();
    for (const [botId, state] of [["a", "needs-you"], ["b", "failed"], ["c", "writing"], ["d", "done"]] as const) happenings.note(botId, { state, reply: { id: "m1", text: "Antiga." }, handed: [{ id: "x", name: "Fiscal" }] });
    expect(happenings.get()).toEqual([]);
  });

  it("says nothing of what changed while it was away", () => {
    const happenings = settled();
    happenings.note("a", { state: "working" });
    happenings.note("b", { state: "working" });
    happenings.connected(false);
    happenings.note("a", { state: "needs-you" });
    happenings.connected(true);
    happenings.note("b", { state: "ready", reply: { id: "m2", text: "Enquanto isso." } });
    expect(happenings.get()).toEqual([]);
    vi.advanceTimersByTime(QUIET_AFTER_CONNECTING_MS);
    happenings.note("b", { state: "working" });
    happenings.note("b", { state: "failed" });
    expect(kinds(happenings)).toEqual(["b:failed"]);
  });

  it("lets each one go in its time", () => {
    const happenings = settled(), seen = vi.fn();
    for (const id of ["a", "b"]) happenings.note(id, { state: "working" });
    happenings.subscribe(seen);
    happenings.note("a", { state: "done" });
    happenings.note("b", { state: "ready", reply: { id: "m1", text: "Pronto." } });
    expect(kinds(happenings)).toEqual(["a:done", "b:reply"]);
    vi.advanceTimersByTime(4_000);
    expect(kinds(happenings)).toEqual(["b:reply"]);
    vi.advanceTimersByTime(2_000);
    expect(happenings.get()).toEqual([]);
    expect(seen).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the dots while it writes, and a call to the person until it is opened or answered", () => {
    const happenings = settled();
    for (const id of ["a", "b", "c"]) happenings.note(id, { state: "working" });
    happenings.note("a", { state: "writing" });
    happenings.note("b", { state: "needs-you" });
    happenings.note("c", { state: "failed" });
    vi.advanceTimersByTime(600_000);
    expect(kinds(happenings)).toEqual(["a:writing", "b:needs-you", "c:failed"]);
    happenings.note("a", { state: "working" });
    happenings.opened("c");
    expect(kinds(happenings)).toEqual(["b:needs-you"]);
    happenings.note("b", { state: "working" });
    expect(happenings.get()).toEqual([]);
  });

  it("does not repeat an old reply, nor a bot already handed to", () => {
    const happenings = settled(), reply = { id: "m1", text: "De ontem." }, fiscal = { id: "x", name: "Fiscal" };
    happenings.note("a", { state: "working", reply, handed: [fiscal] });
    happenings.note("a", { state: "done", reply, handed: [fiscal] });
    expect(kinds(happenings)).toEqual(["a:done"]);
    happenings.note("a", { state: "working", reply, handed: [fiscal, { id: "y", name: "Compras" }] });
    expect(happenings.get()).toMatchObject([{ kind: "handed", text: "Compras" }]);
  });

  it("learns whom a bot had handed to before saying so", () => {
    const happenings = settled();
    happenings.note("a", { state: "working" });
    happenings.note("a", { state: "working", handed: [{ id: "x", name: "Fiscal" }] });
    expect(happenings.get()).toEqual([]);
  });

  it("does not let a lesser happening cover a call to the person", () => {
    const happenings = settled();
    happenings.note("a", { state: "working", handed: [] });
    happenings.note("a", { state: "needs-you", handed: [] });
    happenings.note("a", { state: "needs-you", handed: [{ id: "x", name: "Fiscal" }] });
    expect(kinds(happenings)).toEqual(["a:needs-you"]);
  });

  it("forgets a bot that is gone, and gives the same list until something changes", () => {
    const happenings = settled();
    happenings.note("a", { state: "working" });
    happenings.note("a", { state: "failed" });
    expect(happenings.get()).toBe(happenings.get());
    happenings.forget("a");
    expect(happenings.get()).toEqual([]);
  });
});

describe("newestReply", () => {
  const message = (over: Partial<Message>): Message => ({ id: "m1", role: "bot", kind: "text", at: 1, text: "", ...over } as Message);
  const bot = (messages: Message[], over: Partial<Bot> = {}) => ({ id: "a", settingsOnly: undefined, messages, ...over }) as Bot;

  it("is the first line of the bot's last words, as the list shows them", () => {
    expect(newestReply(bot([message({ text: "\n---\n## **Fechamento** concluído\n\n- 12 títulos" })]))).toEqual({ id: "m1", text: "Fechamento concluído" });
    expect(newestReply(bot([message({ id: "m0" }), message({ id: "m2", role: "user", text: "E ontem?" })]))).toBeNull();
    expect(newestReply(bot([]))).toBeNull();
    expect(newestReply(bot([message({ text: "  \n " })]))).toBeNull();
  });

  it("masks a secret, even one that starts on the first line", () => {
    const text = newestReply(bot([message({ text: "A chave é sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEF e pronto" })]))!.text;
    expect(text).not.toContain("abcdefghij");
    expect(text).toContain("A chave é");
    const pem = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7\n-----END PRIVATE KEY-----";
    expect(newestReply(bot([message({ text: pem })]))?.text ?? "").not.toContain("MIIE");
  });

  it("shows nothing of the conversations of a bot the person only sets up", () => {
    expect(newestReply(bot([message({ text: "Folha de maio" })], { settingsOnly: true }))).toBeNull();
  });
});

it("handedTo names whom a bot's work is with, and only bots the person sees", () => {
  const snapshot = { collaborations: [], running: [{ sourceBotId: "a", targetBotId: "b", threadId: "1" }, { sourceBotId: "c", targetBotId: "a", threadId: "3" }], queued: [{ sourceBotId: "a", targetBotId: "hidden" }, { sourceBotId: "a", targetBotId: "b" }] };
  expect(handedTo(snapshot, "a", [{ id: "a", name: "Conciliador" }, { id: "b", name: "Fiscal" }])).toEqual([{ id: "b", name: "Fiscal" }]);
});
