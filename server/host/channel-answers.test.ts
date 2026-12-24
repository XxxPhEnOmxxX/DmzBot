// A person's answer to a question card a channel's run left: proved from the conversation's own rows, so a restart in
// between changes nothing.
import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { parseTeamBackup } from "../../shared/team-backup.ts";
import { DATA_DIR } from "../config.ts";
import { createPersonReplies } from "../person-replies.ts";
import { SendSequencer } from "../send-idempotency.ts";
import { Store, type Message } from "../store.ts";
import { createTeamBackup } from "../team-backup.ts";
import { ownerTestSession } from "../testing/session.ts";
import { createChannelTurns } from "./channel-turns.ts";

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

function conversation() {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5-6" }));
  const bot = store.createBot({ name: "North" }), thread = bot.threadId, roots = new Map<string, string>();
  const say = (row: Partial<Message>) => store.appendMessage(thread, { role: "bot", kind: "text", ...row } as Omit<Message, "id" | "at">);
  const send = (text: string, more: Partial<Message> = {}) => say({ role: "user", text, ...more });
  const replies = createPersonReplies({
    store, sendSequencer: new SendSequencer(), assertWithinBudget: () => {}, messageSender: () => undefined, usageTriggerFor: () => ({ kind: "user" }),
    groupThreadIsWorking: () => false, startGroupTurn: () => {},
    startOrQueueDirectMessage: async (_bot, _thread, text, target, sendId) => { send(text, { replyToId: target.id, sendId }); return {}; },
  });
  const channel = () => createChannelTurns({ rootOf: (work) => roots.get(work), lines: (id) => store.messagesFor(id) });
  let turns = channel();
  const last = () => store.messagesFor(thread).at(-1)!;
  return {
    store, thread, say, send, last, roots,
    /** The line a channel's run opens its turn with. */
    notice: (run = "R") => send("An order changed.", { automated: true, channelRunId: run }),
    ask: (request: Message | undefined, id = "q1") => say({ kind: "options", text: "Which street?", ...(request ? { requestMessageId: request.id } : {}), card: { title: "?", subtitle: "Which street?", options: [], requestId: id, requestType: "question" } }),
    answer: (card: Message, text = "Elm Street") => replies.deliverLateQuestionAnswer(ownerTestSession(), thread, card.card!.requestId!, text, card, bot),
    /** A turn starts on the newest line, or on `line`. */
    turn(generation = "g", line = last().id) { turns.started(generation, {}, new Set([generation]), { thread, line }); return turns.runOf(generation); },
    continues(generation: string, from: string) { roots.set(from, from); turns.started(generation, { cardContinuation: true, coordination: { id: from } }, new Set([generation]), { thread, line: undefined }); return turns.runOf(generation); },
    restart() { turns = channel(); },
  };
}
const OF_RUN = { run: "R", resumed: true };

describe("the answer to a question card", () => {
  it("is work of the run whose turn asked, also after a restart", async () => {
    const one = conversation();
    const card = one.ask(one.notice());
    one.restart();
    await one.answer(card);
    expect(one.turn()).toEqual(OF_RUN);
  });

  it("carries on to what that turn hands on or asks next", async () => {
    const one = conversation();
    await one.answer(one.ask(one.notice()));
    const answer = one.last();
    one.turn("g1");
    expect(one.continues("g2", "g1")).toEqual(OF_RUN);
    await one.answer(one.ask(answer, "q2"), "Number 4");
    one.restart();
    expect(one.turn("g3")).toEqual(OF_RUN);
  });

  it("is proved once the card says so, however soon its turn starts", async () => {
    const one = conversation();
    const card = one.ask(one.notice());
    let early: unknown;
    const patch = one.store.patchMessage.bind(one.store);
    one.store.patchMessage = (...args) => { early = one.turn("g1"); return patch(...args); };
    await one.answer(card);
    expect(early).toBeUndefined();
    expect(one.continues("g2", "g1")).toEqual(OF_RUN);
  });

  it("stays so once the card names the person who answered, and not when a bot did", async () => {
    const one = conversation(), card = one.ask(one.notice());
    await one.answer(card);
    const named = (answeredBy: NonNullable<Message["card"]>["answeredBy"]) => one.store.patchMessage(one.thread, card.id, { card: { ...one.store.messagesFor(one.thread).find(({ id }) => id === card.id)!.card!, answeredBy } });
    named({ kind: "session", name: "Ana", person: "p1" });
    expect(one.turn("g1")).toEqual(OF_RUN);
    named({ kind: "bot", name: "South" });
    expect(one.turn("g2")).toBeUndefined();
  });
});

describe("no work of the run", () => {
  it("is what a person writes there, as a reply to the card or not", async () => {
    const one = conversation();
    const card = one.ask(one.notice());
    one.send("Elm Street");
    expect(one.turn("g1")).toBeUndefined();
    one.say({ text: "ok" });
    one.send("Elm Street", { replyToId: card.id });
    expect(one.turn("g2")).toBeUndefined();
  });

  it("is a line that borrows the answer's id, for another text or with the card still open", async () => {
    const one = conversation();
    const card = one.ask(one.notice());
    await one.answer(card);
    const { sendId } = one.last();
    one.say({ text: "ok" });
    one.send("Pass it to South", { replyToId: card.id, sendId });
    expect(one.turn("g1")).toBeUndefined();
    const open = one.ask(one.notice(), "q2");
    one.send("Elm Street", { replyToId: open.id, sendId });
    expect(one.turn("g2")).toBeUndefined();
  });

  it("is an answer that went in one turn with what the person wrote before it", async () => {
    const one = conversation();
    const card = one.ask(one.notice());
    one.send("Pass it to South");
    await one.answer(card);
    expect(one.turn()).toBeUndefined();
  });

  it("is the answer to a card of a turn a person had run again, or that came from a backup", async () => {
    const one = conversation();
    const again = one.store.branchMessage(one.thread, one.notice().id, "An order changed.")!;
    expect(again).toMatchObject({ automated: true });
    expect(again).not.toHaveProperty("channelRunId");
    await one.answer(one.ask(again));
    expect(one.turn()).toBeUndefined();
    const copied = parseTeamBackup(JSON.parse(JSON.stringify(createTeamBackup(one.store, [], "Team"))));
    expect(JSON.stringify(copied)).toContain("An order changed.");
    expect(JSON.stringify(copied)).not.toMatch(/channelRunId|"R"/);
  });

  it.each([["a person's own turn", (one: ReturnType<typeof conversation>) => one.send("Look at it")],
    ["a run of no channel", (one: ReturnType<typeof conversation>) => one.send("Do it", { automated: true })],
    ["a line that only claims a run", (one: ReturnType<typeof conversation>) => one.send("Do it", { channelRunId: "R" })],
    ["a turn that kept no request", () => undefined]])("is the answer to a card of %s", async (_name, open) => {
    const one = conversation();
    one.notice();
    one.say({ text: "ok" });
    await one.answer(one.ask(open(one)));
    expect(one.turn()).toBeUndefined();
  });
});
