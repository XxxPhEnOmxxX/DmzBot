import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { OUTSIDE, workOriginSchema, type WorkOrigin } from "../peer-provenance.ts";
import { personKey } from "../person-key.ts";
import { createActingPeople, HandedPeople, onlyTheirs, privateHandBack, withPerson, type ActingLine, type DirectRequest, type RoomRun } from "./acting-person.ts";
import { handoffReply } from "../runtime-coordinator.ts";

const ADA = personKey({ id: "", email: "ada@acme.test" });
const BEN = personKey({ id: "", email: "ben@acme.test" });
const said = (id: string, at: number, person: string | undefined, more: Partial<ActingLine> = {}): ActingLine =>
  ({ id, at, role: "user", ...(person ? { sender: { id: person } } : {}), ...more });
const botLine = (id: string, at: number): ActingLine => ({ id, at, role: "bot" });
const ask = (id: string, at: number): ActingLine => ({ id, at, role: "user", peerAsk: { botId: "chief" } });
const userOrigin = (person?: string): WorkOrigin => ({ kind: "user", request: "File the notes in Notion", ...(person ? { person } : {}) });
const lending = (person?: string): WorkOrigin => ({ kind: "user", request: "File the notes in Notion", ...(person ? { person } : {}), lends: true });

function world(options: { threads?: Record<string, ActingLine[]>; rooms?: string[]; direct?: Record<string, DirectRequest>; runs?: Record<string, RoomRun>; own?: Record<string, { person: string; at: string }>; askers?: Record<string, string> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-acting-person-"));
  const handed = new HandedPeople(join(dir, "handed-people.json"));
  const people = createActingPeople({
    store: { groupByThread: (threadId) => (options.rooms ?? []).includes(threadId) || undefined, messagesFor: (threadId) => options.threads?.[threadId] ?? [] },
    direct: (threadId) => options.direct?.[threadId],
    roomRun: (generation) => options.runs?.[generation],
    handed,
    asker: (_threadId, generation) => options.askers?.[generation] ?? null,
    // host/own-routine.ts: whom a routine's run may use the connections of, in its own conversation.
    ownRoutine: (runId, threadId) => { const run = options.own?.[runId]; return run && (threadId === undefined || threadId === run.at) ? run.person : null; },
  });
  return { people, handed, dir };
}
const request = (generation: string, more: Partial<DirectRequest> = {}): DirectRequest => ({ generation, generations: new Set([generation]), ...more });

describe("work handed on keeps the lent computer only from the hand-on's own record", () => {
  it("a hand-on that could use it passes it on, once; the origin it was built on never carries it", () => {
    const { people } = world({ threads: { ada: [said("m1", 10, ADA)] }, direct: { ada: request("g1", { messageId: "m1" }) } });
    people.handOn({ threadId: "ada", generation: "g1" }, { id: "node-1", rootId: "root-x" }, true);
    expect(people.handedOrigin(userOrigin(), "node-1")).toEqual(lending(ADA));
    people.handOn({ threadId: "ada", generation: "g1" }, { id: "node-1", rootId: "root-x" }, false);
    expect(people.handedOrigin(userOrigin(), "node-1"), "recorded once").toEqual(lending(ADA));
    expect(people.handedOrigin(lending(BEN), "node-unknown"), "nothing recorded, nothing kept").toEqual(userOrigin());
    expect(withPerson(lending(BEN), ADA), "no record for this hop").toEqual(userOrigin(ADA));
    expect(withPerson(lending(), null), "for nobody, it lends nothing").toEqual(userOrigin());
    expect(withPerson(OUTSIDE, ADA, true)).toEqual(OUTSIDE);
    expect(workOriginSchema.parse(lending(ADA))).toEqual(lending(ADA));
  });
  it("survives a restart with the record, and a hand-on that couldn't use it keeps the person but not the computer", () => {
    const { people, dir } = world({ threads: { ada: [said("m1", 10, ADA)] }, direct: { ada: request("g1", { messageId: "m1" }) } });
    people.handOn({ threadId: "ada", generation: "g1" }, { id: "kept", rootId: "r" }, true);
    people.handOn({ threadId: "ada", generation: "g1" }, { id: "plain", rootId: "r" });
    const reread = new HandedPeople(join(dir, "handed-people.json"));
    expect(reread.get("kept")).toMatchObject({ person: ADA, lends: true });
    expect(reread.get("plain")).toEqual({ person: ADA, at: expect.any(Number) });
  });
});

describe("a turn started by a person's own line acts for them", () => {
  it("in any one-on-one conversation, for that turn generation only, until it is stopped", () => {
    const thread = [said("m1", 10, ADA), botLine("b1", 11)];
    const { people } = world({ threads: { t: thread }, direct: { t: request("g1", { messageId: "m1" }) } });
    expect(people.requester("t", "g1")).toBe(ADA);
    expect(people.requester("t"), "the latest generation when none is named").toBe(ADA);
    expect(people.requester("t", "g0"), "another generation proves nothing").toBeNull();
    expect(world({ threads: { t: thread }, direct: { t: request("g1", { messageId: "m1", stopped: true }) } }).people.requester("t", "g1")).toBeNull();
  });

  it("never for a routine, a bot's message or a line nobody can be named for", () => {
    expect(world({ threads: { t: [said("m1", 10, ADA)] }, direct: { t: request("g1", { messageId: "m1", automation: "schedule" }) } }).people.requester("t", "g1"), "a routine's run").toBeNull();
    expect(world({ threads: { t: [ask("m1", 10)] }, direct: { t: request("g1", { messageId: "m1" }) } }).people.requester("t", "g1"), "a bot's line").toBeNull();
    expect(world({ threads: { t: [said("m1", 10, undefined)] }, direct: { t: request("g1", { messageId: "m1" }) } }).people.requester("t", "g1")).toBeNull();
    expect(world({ threads: { t: [said("m1", 10, "not-a-person-key")] }, direct: { t: request("g1", { messageId: "m1" }) } }).people.requester("t", "g1")).toBeNull();
  });

  it("stops acting for them once someone else's words join it: a line sent in, or an answer to one of its cards", () => {
    const base = [said("m0", 5, BEN), said("m1", 10, ADA), botLine("b1", 11)];
    const direct = { t: request("g1", { messageId: "m1" }) };
    expect(world({ threads: { t: base }, direct }).people.requester("t", "g1"), "what was said before her request is context, not a join").toBe(ADA);
    expect(world({ threads: { t: [...base, said("s1", 12, ADA, { steered: true })] }, direct }).people.requester("t", "g1"), "her own follow-up").toBe(ADA);
    expect(world({ threads: { t: [...base, said("s1", 12, BEN, { steered: true })] }, direct }).people.requester("t", "g1"), "Ben's line sent into her turn").toBeNull();
    expect(world({ threads: { t: [...base, said("s1", 12, undefined, { steered: true })] }, direct }).people.requester("t", "g1"), "a line from someone the server can't name").toBeNull();
    expect(world({ threads: { t: [...base, said("r1", 12, undefined, { relayed: true })] }, direct }).people.requester("t", "g1"), "a line another app relayed").toBeNull();
    const card = (person: string) => ({ id: "c1", at: 12, role: "bot", card: { answered: "yes", answeredBy: { kind: "session", person } } });
    expect(world({ threads: { t: [...base, card(ADA)] }, direct }).people.requester("t", "g1")).toBe(ADA);
    expect(world({ threads: { t: [...base, card(BEN)] }, direct }).people.requester("t", "g1"), "Ben answered her turn's card").toBeNull();
    const dismissed = { id: "c2", at: 12, role: "bot", card: { dismissed: true, answeredBy: { kind: "session", person: BEN } } };
    expect(world({ threads: { t: [...base, dismissed] }, direct }).people.requester("t", "g1"), "a card the harness settled carries nobody's words").toBe(ADA);
  });
});

describe("a room run acts for the person whose room line began it", () => {
  const room = { rooms: ["room"] };
  it("for the run's own turn generations, and never once the run is stopped", () => {
    const thread = [said("m0", 5, BEN), said("m1", 10, ADA)];
    expect(world({ ...room, threads: { room: thread }, runs: { g1: { requestMessageId: "m1", cancelled: false } } }).people.requester("room", "g1")).toBe(ADA);
    expect(world({ ...room, threads: { room: thread }, runs: { g1: { requestMessageId: "m1", cancelled: false } } }).people.requester("room", "g2")).toBeNull();
    expect(world({ ...room, threads: { room: thread }, runs: { g1: { requestMessageId: "m1", cancelled: false } } }).people.requester("room"), "a room needs its turn generation").toBeNull();
    expect(world({ ...room, threads: { room: thread }, runs: { g1: { requestMessageId: "m1", cancelled: true } } }).people.requester("room", "g1")).toBeNull();
    expect(world({ ...room, threads: { room: [...thread, said("m2", 20, BEN)] }, runs: { g1: { requestMessageId: "m2", cancelled: false } } }).people.requester("room", "g1"), "Ben's own room line is Ben's").toBe(BEN);
    expect(world({ ...room, threads: { room: thread }, runs: { g1: { requestMessageId: "m0", cancelled: false } } }).people.requester("room", "g1"), "Ada wrote in the room after Ben's line began his run").toBeNull();
  });

  it("joins queued lines only when every one is theirs", () => {
    const own = [said("q1", 10, ADA, { queueId: "a" }), said("q2", 11, ADA, { queueId: "b" })];
    const mixed = [said("q1", 10, BEN, { queueId: "a" }), said("q2", 11, ADA, { queueId: "b" })];
    const run: RoomRun = { requestMessageId: "q2", cancelled: false, queuedQueueIds: ["a", "b"] };
    expect(world({ ...room, threads: { room: own }, runs: { g1: run } }).people.requester("room", "g1")).toBe(ADA);
    expect(world({ ...room, threads: { room: mixed }, runs: { g1: run } }).people.requester("room", "g1"), "Ben's queued line ran in the same turn").toBeNull();
  });

  it("acts for the person handed-on work was handed on for, until someone else writes in the room", () => {
    const run: RoomRun = { cancelled: false, handedFor: { person: ADA, since: 20 } };
    expect(world({ ...room, threads: { room: [said("m0", 5, BEN), ask("a1", 20)] }, runs: { g1: run } }).people.requester("room", "g1")).toBe(ADA);
    expect(world({ ...room, threads: { room: [ask("a1", 20), said("m2", 21, BEN)] }, runs: { g1: run } }).people.requester("room", "g1")).toBeNull();
    expect(world({ ...room, threads: { room: [] }, runs: { g1: { cancelled: false } } }).people.requester("room", "g1"), "a room run nobody started").toBeNull();
  });
});

describe("work handed on acts for whoever the turn that handed it on acted for", () => {
  it("records it once as the work is handed on, and the receiving turn acts for them", () => {
    const { people } = world({ threads: { ada: [said("m1", 10, ADA)] }, direct: { ada: request("root-1", { messageId: "m1" }) } });
    people.handOn({ threadId: "ada", generation: "root-1" }, { id: "node-1", rootId: "root-1" });
    expect(people.handedOrigin(userOrigin(), "node-1")).toEqual(userOrigin(ADA));
    expect(people.handedOrigin(userOrigin(BEN), "root-1"), "the turn that handed it on is kept too, for a restart").toEqual(userOrigin(ADA));
    expect(people.handedOrigin(OUTSIDE, "node-1"), "outside work never carries a person").toEqual(OUTSIDE);
    expect(people.handedOrigin(userOrigin(BEN), "node-unknown"), "work nobody recorded acts for nobody").toEqual(userOrigin());
    expect(people.handedRun("node-1")).toEqual({ person: ADA, since: expect.any(Number) });
  });

  it("a delegated turn acts for its person only while nobody else has written in its conversation", () => {
    const direct = { work: request("g2", { messageId: "a1", origin: userOrigin(ADA) }) };
    expect(world({ threads: { work: [ask("a1", 20), botLine("b1", 21)] }, direct }).people.requester("work", "g2")).toBe(ADA);
    expect(world({ threads: { work: [said("x", 1, BEN), ask("a1", 20)] }, direct }).people.requester("work", "g2"), "Ben wrote in this work thread").toBeNull();
    expect(world({ threads: { work: [ask("a1", 20)] }, direct: { work: request("g2", { messageId: "a1", origin: userOrigin() }) } }).people.requester("work", "g2"), "handed on for nobody").toBeNull();
    expect(world({ threads: { work: [ask("a1", 20)] }, direct: { work: request("g2", { messageId: "a1", origin: OUTSIDE }) } }).people.requester("work", "g2")).toBeNull();
  });

  it("never lets Ben's chain hand on Ada: each piece of work keeps the person of the turn that handed it on", () => {
    const { people } = world({
      threads: { ada: [said("m1", 10, ADA)], ben: [said("m2", 11, BEN)], routine: [said("r1", 12, undefined)] },
      direct: { ada: request("ga", { messageId: "m1" }), ben: request("gb", { messageId: "m2" }), routine: request("gr", { messageId: "r1", automation: "schedule" }) },
    });
    people.handOn({ threadId: "ada", generation: "ga" }, { id: "from-ada", rootId: "ga" });
    people.handOn({ threadId: "ben", generation: "gb" }, { id: "from-ben", rootId: "gb" });
    people.handOn({ threadId: "routine", generation: "gr" }, { id: "from-routine", rootId: "gr" });
    people.handOn({ threadId: "ben", generation: "gb" }, { id: "from-ada", rootId: "ga" });
    expect(people.handedRun("from-ada")?.person, "recorded once: a later hand-on of the same work changes nothing").toBe(ADA);
    expect(people.handedRun("from-ben")?.person).toBe(BEN);
    expect(people.handedRun("from-routine"), "a routine's work acts for nobody").toBeUndefined();
  });
});

describe("work a room goal's step handed on", () => {
  const step = () => {
    const made = world({ rooms: ["room", "other"], threads: { room: [said("m1", 10, ADA)], other: [] }, askers: { step: ADA } });
    made.people.handOn({ threadId: "room", generation: "step" }, { id: "node-1", rootId: "step" }, true);
    return made;
  };

  it("keeps who asked for it through a restart, to stop it and for their permissions", () => {
    const { people, dir } = step();
    expect(people.askerOfWork("node-1")).toBe(ADA);
    expect(new HandedPeople(join(dir, "handed-people.json")).asker("node-1")).toBe(ADA);
  });

  it("lends nothing of theirs, before or after a restart: no apps, no computer", () => {
    const { people, dir } = step();
    const handed = new HandedPeople(join(dir, "handed-people.json"));
    const after = createActingPeople({
      store: { groupByThread: () => true, messagesFor: () => [] }, direct: () => undefined, handed,
      roomRun: () => ({ cancelled: false, handedFor: after.handedRun("node-1") }),
    });
    for (const each of [people, after]) {
      expect(each.handedRun("node-1")).toBeUndefined();
      expect(each.handedOrigin(lending(ADA), "node-1")).toEqual(userOrigin());
    }
    expect(handed.get("node-1")).toBeUndefined();
    expect(after.requester("other", "resumed")).toBeNull();
    expect(after.connectionPerson("other", "resumed")).toBeNull();
  });

  it("is nobody's when nobody is known to have asked", () => {
    const { people } = world({ rooms: ["room"], askers: { step: ADA } });
    people.handOn({ threadId: "room", generation: "unknown" }, { id: "plain", rootId: "unknown" });
    expect(people.askerOfWork("plain")).toBeUndefined();
  });
});

describe("the record of handed-on work", () => {
  it("reads a file saved before askers were kept, and drops an asker it can't read with the file", () => {
    const { dir } = world();
    const file = join(dir, "handed-people.json");
    writeFileSync(file, JSON.stringify({ v: 1, work: { "node-1": { person: ADA, at: 1 } } }));
    expect(new HandedPeople(file).get("node-1")?.person).toBe(ADA);
    expect(new HandedPeople(file).asker("node-1")).toBeUndefined();
    writeFileSync(file, JSON.stringify({ v: 1, work: {}, askers: { "node-1": { person: "someone", at: 1 } } }));
    expect(new HandedPeople(file).asker("node-1")).toBeUndefined();
  });

  it("survives a restart, in a file only the server reads", () => {
    const { handed, dir } = world();
    handed.record("node-1", ADA);
    const file = join(dir, "handed-people.json");
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(new HandedPeople(file).get("node-1")?.person).toBe(ADA);
    expect(readFileSync(file, "utf8")).not.toContain("ada@acme.test");
  });

  it("holds nobody when its file is damaged, and refuses ids and people it can't read", () => {
    const { dir } = world();
    const file = join(dir, "handed-people.json");
    writeFileSync(file, JSON.stringify({ v: 1, work: { "node-1": { person: "someone", at: 1 } } }));
    expect(new HandedPeople(file).get("node-1")).toBeUndefined();
    writeFileSync(file, "{not json");
    const handed = new HandedPeople(file);
    handed.record("../escape", ADA);
    handed.record("node-2", "p_short");
    handed.record("node-3", null);
    expect([handed.get("../escape"), handed.get("node-2"), handed.get("node-3")]).toEqual([undefined, undefined, undefined]);
  });

  it("forgets work handed on more than thirty days ago", () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-acting-person-"));
    let now = 1_000;
    const handed = new HandedPeople(join(dir, "handed-people.json"), () => now);
    handed.record("old", ADA);
    now += 31 * 24 * 60 * 60_000;
    handed.record("new", BEN);
    expect(handed.get("old")).toBeUndefined();
    expect(handed.get("new")?.person).toBe(BEN);
  });
});

describe("the person on a handed-on origin", () => {
  it("is set only on a person's own request, and only to a person's key", () => {
    expect(withPerson(userOrigin(), ADA)).toEqual(userOrigin(ADA));
    expect(withPerson(userOrigin(ADA), null)).toEqual(userOrigin());
    expect(withPerson(userOrigin(), "someone")).toEqual(userOrigin());
    expect(withPerson(OUTSIDE, ADA)).toEqual(OUTSIDE);
  });

  it("is kept when a queued handed-on message is read back, and dropped when it is not a person's key", () => {
    expect(workOriginSchema.parse(userOrigin(ADA))).toEqual(userOrigin(ADA));
    expect(workOriginSchema.safeParse({ ...userOrigin(), person: "../ada" }).success).toBe(false);
  });

  it("counts only words that came after the request", () => {
    const thread = [said("m0", 5, BEN), said("m1", 10, ADA), said("m2", 15, BEN)];
    expect(onlyTheirs(thread, ADA, 10)).toBe(false);
    expect(onlyTheirs(thread.slice(0, 2), ADA, 10)).toBe(true);
  });
});

describe("what work in one person's private chat hands back", () => {
  const place = (parent: string | null) => ({ child: ADA, parent, bot: "Helper", person: "Ada" });
  const done = { ok: true, text: "Ada's latest email: the Q3 salary review.", evidence: { summary: "read 1 email from the board" } };

  it("to a chat others read: only where the result is, never the result or what was observed", () => {
    expect(privateHandBack(done, place(null))).toEqual({ ok: true, text: "Done. The result is in Helper's chat with Ada." });
    expect(privateHandBack({ ok: false, text: "Gmail said the board's thread is gone." }, place(null)).text).toBe("It stopped before it finished. The result is in Helper's chat with Ada.");
    const approval: Parameters<typeof privateHandBack>[0] = privateHandBack({ ok: true, text: "Did not run.", approvalAsk: "Approve “Bash: cat salary.csv”?" }, place(null));
    expect(approval.approvalAsk, "an unanswered approval names no private action").toBe("Helper has a question for Ada, in Helper's chat with Ada.");
    expect(approval.privateQuestion).toBe(true);
    expect(privateHandBack(done, place(BEN)).text, "another person's private chat reads none of hers").toBe("Done. The result is in Helper's chat with Ada.");
  });

  it("keeps a question a question, with its words left in her chat", () => {
    const asked = privateHandBack({ ok: true, text: "Found two.\nNEEDS INPUT: Forward the salary review to Ben?", cards: { question: "Forward the salary review to Ben?", ids: ["c1"] } }, place(null));
    expect(asked).toEqual({ ok: true, text: "NEEDS INPUT: Helper has a question for Ada, in Helper's chat with Ada.", cards: { question: "Helper has a question for Ada, in Helper's chat with Ada.", ids: ["c1"] }, privateQuestion: true });
    expect(privateHandBack({ ok: true, text: "Found two.\nNEEDS INPUT: Forward it to Ben?" }, place(null)), "only she can answer it").toMatchObject({ privateQuestion: true });
    expect(privateHandBack({ ok: true, text: "Found two.\nNEEDS INPUT: 无" }, place(null)), "a line that asks nothing").toEqual({ ok: true, text: "Done. The result is in Helper's chat with Ada." });
    expect(privateHandBack({ ok: true, text: "Found two.\nNEEDS INPUT: Which account?\nDefault: staging" }, place(null)), "a question with a default").toMatchObject({ text: "NEEDS INPUT: Helper has a question for Ada, in Helper's chat with Ada.", privateQuestion: true });
  });

  it("hands everything back into her own private chat, and anything from a chat others read already", () => {
    expect(privateHandBack(done, place(ADA))).toBe(done);
    expect(privateHandBack(done, { child: null, parent: null, bot: "Helper", person: "them" })).toBe(done);
  });

  it("redacts an explicit question even when its line lies beyond the summary", () => {
    const outcome = { ok: true, ...handoffReply(`${"x".repeat(12_001)}\nNEEDS INPUT: Forward the salary review to Ben?\nDefault: Forward it`) };
    const safe = privateHandBack(outcome, place(null));
    expect(safe).toEqual({ ok: true, text: "NEEDS INPUT: Helper has a question for Ada, in Helper's chat with Ada.",
      question: "Helper has a question for Ada, in Helper's chat with Ada.", privateQuestion: true });
    expect(JSON.stringify(safe)).not.toContain("salary");
    expect(privateHandBack(outcome, place(BEN))).toEqual(safe);
    expect(privateHandBack(outcome, place(ADA))).toBe(outcome);
  });

  it("keeps an explicit absence of a question when the shortened summary ends on one", () => {
    const outcome = { ok: true, text: "NEEDS INPUT: Forward the salary review to Ben?", question: null };
    expect(privateHandBack(outcome, place(null))).toEqual({ ok: true, text: "Done. The result is in Helper's chat with Ada.", question: null });
  });
});

describe("handing on for the desktop app's own window", () => {
  it("records the lender for work that lends when no person's line names one, and nothing for work that doesn't", () => {
    const { people, handed } = world({ threads: { own: [{ id: "m1", at: 1, role: "user" }] }, direct: { own: request("g1", { messageId: "m1" }) } });
    expect(people.requester("own", "g1")).toBeNull();
    people.handOn({ threadId: "own", generation: "g1" }, { id: "lends", rootId: "r" }, true, ADA);
    people.handOn({ threadId: "own", generation: "g1" }, { id: "plain", rootId: "r2" }, false, ADA);
    expect(handed.get("lends")).toMatchObject({ person: ADA, lends: true });
    expect(handed.get("plain")).toBeUndefined();
    expect(people.handedOrigin(userOrigin(), "lends")).toMatchObject({ person: ADA, lends: true });
  });

  it("records nobody when another person's words joined the turn, or its line was steered in", () => {
    const joined = world({ threads: { own: [{ id: "m1", at: 1, role: "user" }, said("m2", 2, BEN)] }, direct: { own: request("g1", { messageId: "m1" }) } });
    joined.people.handOn({ threadId: "own", generation: "g1" }, { id: "n", rootId: "r" }, true, ADA);
    expect(joined.handed.get("n")).toBeUndefined();
    const named = world({ threads: { ada: [said("m1", 1, ADA), said("m2", 2, BEN)] }, direct: { ada: request("g1", { messageId: "m1" }) } });
    named.people.handOn({ threadId: "ada", generation: "g1" }, { id: "n", rootId: "r" }, true, ADA);
    expect(named.handed.get("n")).toBeUndefined();
    const steered = world({ threads: { own: [{ id: "m1", at: 1, role: "user", steered: true }] }, direct: { own: request("g1", { messageId: "m1" }) } });
    steered.people.handOn({ threadId: "own", generation: "g1" }, { id: "n", rootId: "r" }, true, ADA);
    expect(steered.handed.get("n")).toBeUndefined();
  });

  it("keeps the person whose own line started the turn over the lender", () => {
    const { people, handed } = world({ threads: { ada: [said("m1", 1, ADA)] }, direct: { ada: request("g1", { messageId: "m1" }) } });
    people.handOn({ threadId: "ada", generation: "g1" }, { id: "n", rootId: "r" }, true, BEN);
    expect(handed.get("n")?.person).toBe(ADA);
  });
});

describe("whose connections serve a turn a routine began (2026-12-17-21)", () => {
  const routineOrigin: WorkOrigin = { kind: "outside", routine: "r1" };
  const threads: Record<string, ActingLine[]> = { "run-chat": [said("p1", 10, undefined)], work: [ask("a1", 20)], deep: [ask("a2", 30)], room: [said("m1", 40, undefined)] };
  const direct: Record<string, DirectRequest> = { "run-chat": request("gr", { messageId: "p1", automation: "schedule", automationRunId: "run-1", origin: routineOrigin }) };
  const own = { "run-1": { person: ADA, at: "run-chat" } };
  const turn = { threadId: "run-chat", generation: "gr" };
  /** The work handed on as the receiving turn's request carries it. */
  const receiving = (people: ReturnType<typeof world>["people"], generation: string, messageId: string, workId: string) =>
    request(generation, { messageId, origin: people.handedOrigin(routineOrigin, workId) });

  it("its own run uses its author's, without ever being a request of theirs", () => {
    const { people } = world({ threads, direct, own });
    expect(people.connectionPerson("run-chat", "gr")).toBe(ADA);
    expect(people.requester("run-chat", "gr"), "no hand-on as theirs, no about-me, no memory, no asks").toBeNull();
    expect(world({ threads, direct }).people.connectionPerson("run-chat", "gr"), "not their own routine").toBeNull();
    const joined = { ...threads, "run-chat": [...threads["run-chat"]!, said("m2", 11, BEN)] };
    expect(world({ threads: joined, direct, own }).people.connectionPerson("run-chat", "gr"), "someone else wrote in it").toBeNull();
  });

  it("work it hands on uses them too, one and two hops and after a restart, and is still nobody's request", () => {
    const handedOn: Record<string, DirectRequest> = { ...direct };
    const { people, dir } = world({ threads, direct: handedOn, own });
    people.handOn(turn, { id: "node-1", rootId: "gr" });
    handedOn.work = receiving(people, "gw", "a1", "node-1");
    expect(handedOn.work.origin).toEqual({ kind: "outside", routine: "r1", run: "run-1" });
    people.handOn({ threadId: "work", generation: "gw" }, { id: "node-2", rootId: "gr" });
    handedOn.deep = receiving(people, "gd", "a2", "node-2");
    for (const [threadId, generation] of [["work", "gw"], ["deep", "gd"]] as const) {
      expect(people.connectionPerson(threadId, generation), threadId).toBe(ADA);
      expect(people.requester(threadId, generation), threadId).toBeNull();
    }
    expect(people.handedRun("node-1"), "no room run and no turn record acts for them").toBeUndefined();
    expect(people.handedOrigin(userOrigin(), "node-1"), "never a person's request").toEqual(userOrigin());
    expect(people.handedOrigin(OUTSIDE, "node-1")).toEqual(OUTSIDE);
    expect(new HandedPeople(join(dir, "handed-people.json")).get("node-1")).toMatchObject({ person: ADA, run: "run-1" });
  });

  it("acts for nobody in a room, after another person wrote, or once the routine is no longer theirs", () => {
    const run = { kind: "outside", routine: "r1", run: "run-1" } as const;
    const work = { work: request("gw", { messageId: "a1", origin: run }) };
    expect(world({ threads, direct: work, own }).people.connectionPerson("work", "gw")).toBe(ADA);
    expect(world({ threads: { ...threads, work: [ask("a1", 20), said("m2", 21, BEN)] }, direct: work, own }).people.connectionPerson("work", "gw"), "Ben wrote after").toBeNull();
    expect(world({ threads, direct: work }).people.connectionPerson("work", "gw"), "off or changed since").toBeNull();
    expect(world({ threads, rooms: ["room"], own, direct: { room: request("gm", { origin: run }) }, runs: { gm: { cancelled: false } } }).people.connectionPerson("room", "gm")).toBeNull();
  });

  it("a thread it opens carries the run, and no other turn's does", () => {
    const { people } = world({ threads, direct, own });
    expect(people.openedOrigin(turn, routineOrigin)).toEqual({ kind: "outside", routine: "r1", run: "run-1" });
    expect(world({ threads, direct }).people.openedOrigin(turn, routineOrigin)).toEqual(routineOrigin);
    expect(people.openedOrigin(turn, userOrigin(ADA))).toEqual(userOrigin(ADA));
  });
});

describe("work handed on by a turn with words from a messenger in it", () => {
  const made = () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-acting-person-")), file = join(dir, "handed-people.json");
    const people = createActingPeople({
      store: { groupByThread: (threadId) => threadId === "room" || undefined, messagesFor: (threadId) => (threadId === "room" ? [] : [said("m1", 10, ADA)]) },
      direct: (threadId) => (threadId === "room" ? undefined : request(threadId === "far" ? "g-far" : "g-web", { messageId: "m1" })),
      roomRun: () => undefined, handed: new HandedPeople(file), asker: () => ADA,
      throughMessenger: (_threadId, generation) => generation.endsWith("far"),
    });
    people.handOn({ threadId: "far", generation: "g-far" }, { id: "work-far", rootId: "r" });
    people.handOn({ threadId: "web", generation: "g-web" }, { id: "work-web", rootId: "r" });
    people.handOn({ threadId: "room", generation: "step-far" }, { id: "step-far", rootId: "r" });
    return { people, file };
  };

  it("is known as such after a restart, for the person or only for who asked, and other work is not", () => {
    const { people, file } = made();
    const reread = new HandedPeople(file);
    for (const id of ["work-far", "step-far"]) {
      expect(people.handedByMessenger(id), id).toBe(true);
      expect(reread.byMessenger(id), id).toBe(true);
    }
    for (const id of ["work-web", "never"]) expect(reread.byMessenger(id), id).toBe(false);
    expect(reread.get("work-far")?.person).toBe(ADA);
  });

  it("says so in the origin of what it starts, a routine's too", () => {
    const { people } = made();
    expect(people.handedOrigin(userOrigin(), "work-far")).toEqual({ ...userOrigin(ADA), messenger: true });
    expect(people.handedOrigin(userOrigin(), "work-web")).toEqual(userOrigin(ADA));
    expect(people.handedOrigin(OUTSIDE, "work-far")).toEqual({ ...OUTSIDE, messenger: true });
  });
});
