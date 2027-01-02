import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { failedTurnTool } from "../../shared/failed-turn.ts";
import { messengerSendId } from "../messenger-lines.ts";
import { openMessengers } from "../messengers/db.ts";
import type { OutItem } from "../messengers/outbox.ts";
import { createOwners } from "../messengers/owner.ts";
import { sealSender } from "../messengers/sender.ts";
import { personKeyOf } from "../person-key.ts";
import type { Message } from "../store.ts";
import { createMessengerReply, type MessengerReplyDeps, type SettledReply, undoneAmong } from "./messenger-reply.ts";

const ANA = personKeyOf("ana"), KEY = "a".repeat(43), OTHER = "b".repeat(43);
const line = (id: string, more: Partial<Message>): Message => ({ id, at: 0, role: "bot", kind: "text", text: id, ...more }) as Message;
const far = (id: string, key = KEY, more: Partial<Message> = {}) => line(id, { role: "user", sendId: messengerSendId(key), sender: { name: "Ana", id: ANA }, ...more });
const web = (id: string) => line(id, { role: "user", sendId: "web-0123456789abcdef", sender: { name: "Ana", id: ANA } });
const last = (id: string, more: Partial<Message> = {}) => line(id, { turnId: "t", turnTerminal: true, ...more });

let quotes: string | undefined, replied: [string, number][] = [];
let clock = 0, undone = false, since: number[] = [], path: Message[], out: OutItem[], finished: unknown[][], owner: string | undefined, told: string[], toldOf: (string | null | undefined)[], sent: string[], contact = false;
const deps = (): MessengerReplyDeps => ({
  store: { activePath: () => path },
  conversationOf: (key) => ({ [KEY]: "talk", [OTHER]: "elsewhere" })[key] ?? null,
  quotesOf: (key) => (key === KEY ? quotes : undefined),
  personId: (key) => (key === ANA ? "ana" : null),
  now: () => clock, contact: () => contact, ownerOf: () => owner, undone: () => undone, finished: (...one) => { finished.push(one); },
  alreadyOut: (_thread, message) => sent.includes(message),
  saidSince: (conversation, at) => conversation === "talk" && since.some((one) => one >= at),
  repliedSince: (conversation, at) => replied.some(([there, when]) => there === conversation && when >= at),
  file: (at) => (at === "/gone" ? null : { ref: at.slice(1), bytes: 7 }),
  enqueue: (item) => { out.push(item); return "id"; },
  say: (conversation, bot, what, answering) => { told.push(`${conversation} ${bot} ${what}`); toldOf.push(answering); },
});
const make = () => createMessengerReply(deps());
const turn = { bot: { id: "bot" }, threadId: "main", turnId: "t", stoppedByPerson: false, internal: false };
const settle = (more: Partial<SettledReply> = {}) => make().turnSettled({ ...turn, ...more });
const failed = (more: object = {}) => ({ ending: { stop: undefined, cause: "Error: secret path /x", interrupted: false, ...more } });

beforeEach(() => {
  clock = 0; quotes = undefined; replied = []; undone = false; since = []; path = []; out = []; told = []; toldOf = []; sent = []; contact = false; finished = []; owner = "bot"; });

it("work handed on is undone when a part failed or was stopped, unless the same bot did it later", () => {
  const work = (...all: [string, "failed" | "cancelled" | "completed" | "running", ("none" | "resume")?][]) => undoneAmong(all.map(([botId, status, reply = "resume"]) => ({ botId, status, reply })));
  expect([work(["a", "failed"]), work(["a", "cancelled"], ["b", "completed"]), work(["a", "completed"], ["a", "failed"])]).toEqual([true, true, true]);
  expect([work(), work(["a", "completed"], ["b", "running"]), work(["a", "failed"], ["a", "completed"]), work(["a", "failed", "none"])]).toEqual([false, false, false, false]);
});

it("says what may be said there, and nothing when nothing is left", () => {
  path = [far("u"), last("b", { text: "Sure.\n[SILENCE ASKED]" })];
  createMessengerReply({ ...deps(), answeredInGroup: (conversation, text) => (conversation === "talk" ? text.replace("\n[SILENCE ASKED]", "") : "") }).turnSettled(turn);
  expect(out.map(({ text }) => text)).toEqual(["Sure."]);
  out = [];
  createMessengerReply({ ...deps(), answeredInGroup: () => "" }).turnSettled(turn);
  expect(out).toEqual([]);
});

describe("whom a turn that began is to answer", () => {
  const answered = () => make().answered("main");
  it("is who wrote the last message it reads, while no turn has answered it", () => {
    path = [far("q")];
    expect(answered()).toEqual({ conversation: "talk", person: "ana", answering: KEY });
    path = [far("q"), line("half", { turnId: "t" })];
    expect(answered(), "what the turn itself has said so far").toMatchObject({ answering: KEY });
  });

  it("is nobody there when it was asked on the web, by another bot, or began by itself", () => {
    for (const lines of [[], [web("q")], [far("q"), last("a"), web("q2")], [far("q", KEY, { peerAsk: true } as object)], [far("q"), last("a")], [far("q", "c".repeat(43))]] as Message[][]) {
      path = lines;
      expect(answered(), JSON.stringify(lines.map(({ id }) => id))).toBeNull();
    }
  });
});

describe("the voice note made of an answer, which is ready after it", () => {
  const note = { path: "/note", mime: "audio/mpeg" };
  it("follows the answer to where it went, alone", () => {
    path = [far("q"), last("Done.")];
    make().noteLanded(turn, note);
    expect(out).toEqual([{ conversation: "talk", purpose: "reply", bot: "bot", person: "ana", answering: KEY, files: [{ ref: "note", bytes: 7, kind: "audio", name: "note", mime: "audio/mpeg" }], from: { thread: "main", message: "Done." } }]);
  });

  it("stays on the web when the answer did, and when the turn failed", () => {
    path = [far("q"), web("w"), last("Done.")];
    make().noteLanded(turn, note);
    path = [far("q"), last("Half.")];
    make().noteLanded({ ...turn, ...failed() }, note);
    expect(out).toEqual([]);
  });
});

describe("a group, which no bot has for itself", () => {
  it("is where a turn that nobody's call began still says what it has to say, and that it failed", () => {
    contact = true; owner = undefined;
    path = [far("q", KEY, { sender: undefined }), last("I will look.", { turnId: "before" }), last("It is done.")];
    settle();
    expect(out).toMatchObject([{ conversation: "talk", purpose: "reply", bot: "bot", answering: null, text: "It is done." }]);
    expect(out[0]).not.toHaveProperty("person");
    expect(out[0], "nor what it does not know").not.toHaveProperty("quotes");
    quotes = "m-9"; out.length = 0;
    settle();
    expect(out, "the answer quotes the message that called").toMatchObject([{ conversation: "talk", quotes: "m-9" }]);
    path = path.slice(0, 2);
    settle(failed());
    make().workLost({ id: "bot" }, "main");
    expect([told, finished]).toEqual([["talk bot failed"], []]);
  });
});

describe("a turn that nobody's message began", () => {
  const before = () => [far("q"), last("I will look.", { turnId: "before" })];
  it("goes where the last one did, but answers nothing that was written", () => {
    path = [...before(), last("It arrived.")];
    settle();
    make().noteLanded(turn, { path: "/note", mime: "audio/mpeg" });
    expect(out.map(({ conversation, answering }) => [conversation, answering])).toEqual([["talk", null], ["talk", null]]);
    path = before();
    settle(failed());
    expect([told, toldOf]).toEqual([["talk bot failed"], [null]]);
  });

  it("is not one whose message came while another ran, nor one that failed", () => {
    path = [...before(), far("q2"), last("Done.")];
    settle();
    expect(out[0]!.answering).toBe(KEY);
    path = [far("q")];
    settle(failed());
    expect(toldOf).toEqual([KEY]);
  });
});

describe("a bot that passed the contact's conversation on", () => {
  const theirs = (id: string) => line(id, { role: "user", sendId: messengerSendId(KEY) });
  beforeEach(() => { contact = true; owner = "other"; });

  it("tells whoever has it what the work it had handed on came to, once", () => {
    path = [theirs("q"), last("I will look.", { turnId: "before" }), last("It weighs 40 kg.")];
    // The server itself begins the turn that reads what a colleague answered.
    settle({ internal: true });
    expect([finished, out]).toEqual([[["talk", KEY, "bot", "It weighs 40 kg.", false]], []]);
  });

  it("says that it failed when some of that work did not get done, or the turn that reads it does not", async () => {
    path = [theirs("q"), last("I will look.", { turnId: "before" }), last("They could not weigh it.")];
    undone = true;
    settle({ internal: true });
    expect(finished).toEqual([["talk", KEY, "bot", "They could not weigh it.", true]]);
    finished = [];
    path = [theirs("q"), last("I will look.", { turnId: "before" }), last("Half.")];
    settle({ internal: true, ...failed() });
    expect([finished, told], "never the cause nor half an answer").toEqual([[["talk", KEY, "bot", "", true]], []]);
  });

  it("says so also when the work ends with no turn to read it", () => {
    path = [theirs("q"), last("I will look.", { turnId: "before" })];
    make().workLost({ id: "bot" }, "main");
    expect(finished).toEqual([["talk", KEY, "bot", "", true]]);
  });

  it("says so when the very turn that passed it on is stopped, and with it what that one had handed on", () => {
    path = [theirs("q")];
    make().workLost({ id: "bot" }, "main");
    expect(finished).toEqual([["talk", KEY, "bot", "", true]]);
  });

  it("says nothing of it while the bot has the conversation, nor when the turn goes on by itself", async () => {
    const reply = make(), before = [theirs("q"), last("I will look.", { turnId: "before" })];
    path = before;
    settle({ internal: true, ...failed(), carriesOn: Promise.resolve("again") });
    settle({ internal: true, ...failed({ stop: { handoffPath: "/x" } }) });
    owner = "bot";
    reply.workLost({ id: "bot" }, "main");
    await Promise.resolve();
    expect(finished).toEqual([]);
  });

  it("does not tell the words of the very turn that passed it on", () => {
    path = [theirs("q"), last("Passed on.")];
    settle();
    settle(failed());
    expect(finished).toEqual([]);
  });

  it("says nothing of it for a linked person, who reads it on the web", () => {
    contact = false;
    path = [far("q"), last("I will look.", { turnId: "before" }), last("It weighs 40 kg.")];
    settle();
    expect(finished).toEqual([]);
  });
});

describe("a failure told while the server stops and starts", () => {
  let dir: string, store: ReturnType<typeof openMessengers>, woken: number;
  const open = () => { store = openMessengers(dir); };
  const keyAt = (n: number) => String(n).padStart(43, "k");
  const reply = () => {
    const owners = createOwners(store);
    return createMessengerReply({ ...deps(), conversationOf: () => "talk", finished: (...one) => { if (owners.finished(...one)) woken++; } });
  };
  const asks = (key: string) => { path = [line("q", { role: "user", sendId: messengerSendId(key) }), last("I will look.", { turnId: "before" })]; };
  const notices = () => Number(store.db.prepare("SELECT count(*) AS n FROM inbox WHERE sealed IS NOT NULL").get()!.n);
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "dmz-reply-")); woken = 0; contact = true; owner = "other";
    open();
    store.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at) VALUES ('rui', 'c', ?, ?, 1)").run(KEY, sealSender(store, "contact", "rui", { id: "id-rui" }));
    store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed) VALUES ('talk', 'c', ?, 'direct', 'rui', x'00')").run(KEY);
    const came = store.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at) VALUES ('talk', ?, 1, 1)");
    store.transaction(() => { for (let n = 0; n <= 1_001; n++) came.run(keyAt(n)); });
  });
  afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

  it("is told once, by the turn cut short before and the work that is over after", () => {
    asks(keyAt(0));
    reply().turnSettled({ ...turn, internal: true, ...failed() });
    reply().workLost({ id: "bot" }, "main");
    expect([notices(), woken]).toEqual([1, 1]);
    store.close();
    open();
    reply().workLost({ id: "bot" }, "main");
    expect([notices(), woken]).toEqual([1, 1]);
  });

  it("is told once however many others failed meanwhile, and each of those too", () => {
    const one = reply();
    for (let n = 0; n <= 1_001; n++) { asks(keyAt(n)); one.workLost({ id: "bot" }, "main"); }
    asks(keyAt(0));
    one.workLost({ id: "bot" }, "main");
    expect([notices(), woken]).toEqual([1_002, 1_002]);
  });

  it("is told of each bot that had handed work on", () => {
    asks(keyAt(0));
    reply().workLost({ id: "bot" }, "main");
    reply().workLost({ id: "third" }, "main");
    expect(notices()).toBe(2);
  });
});

describe("the answer to an outside contact", () => {
  const theirs = (id: string) => line(id, { role: "user", sendId: messengerSendId(KEY) });
  it("leaves for nobody in particular, and only in a contact's conversation", () => {
    path = [theirs("q"), last("Yes, we have it.")];
    settle();
    expect(out, "a line without its person elsewhere").toEqual([]);
    contact = true;
    settle();
    expect(out).toEqual([{ conversation: "talk", purpose: "reply", bot: "bot", answering: KEY, text: "Yes, we have it.", from: { thread: "main", message: "Yes, we have it." } }]);
  });

  it("is not what the bot tells an operator who guides it on the web", () => {
    contact = true;
    path = [theirs("q"), last("Yes."), web("Offer them ten."), last("Understood.")];
    settle();
    expect(out).toEqual([]);
  });
});

describe("an answer the server stopped before handing over", () => {
  const takeUp = () => { make().takeUp({ id: "bot" }, "main"); return out.map(({ text }) => text); };
  const ended = (id: string, more: Partial<Message> = {}) => last(id, { turnSucceeded: true, at: 50, ...more });
  it("goes as it would have, whatever was written after it", () => {
    path = [far("q"), ended("Done."), far("q2")];
    expect(takeUp()).toEqual(["Done."]);
    expect(out[0]).toEqual({ conversation: "talk", purpose: "reply", bot: "bot", person: "ana", answering: KEY, text: "Done.", from: { thread: "main", message: "Done." } });
  });

  it("goes only when nothing of the bot's went since, a word on the work included", () => {
    path = [far("q"), ended("Done.")];
    since = [50];
    expect(takeUp()).toEqual([]);
    since = [49];
    expect(takeUp()).toEqual(["Done."]);
  });

  it("is of the last turn that ended, well, and asked for there", () => {
    for (const lines of [[], [far("q")], [far("q"), line("half", { turnId: "t" })], [far("q"), ended("No.", { turnSucceeded: false })], [far("q"), ended("Old."), far("q2"), ended("No.", { turnId: "u", turnSucceeded: false })], [far("q"), web("w"), ended("Here.")]]) {
      path = lines;
      expect(takeUp(), lines.map(({ id }) => id).join()).toEqual([]);
    }
  });
});

describe("the answer of a turn", () => {
  it("leaves by the messenger the last message read came by: only the final text", () => {
    path = [web("w"), last("old", { turnId: "before" }), far("q"), line("thinking aloud", { turnId: "t" }), last("Done.")];
    settle();
    expect(out).toEqual([{ conversation: "talk", purpose: "reply", bot: "bot", person: "ana", answering: KEY, text: "Done.", from: { thread: "main", message: "Done." } }]);
  });

  it("stays on the web when the last message read was written there, and follows one that came by another channel, to both (2027-01-02-16)", () => {
    path = [far("q"), web("w"), last("Done.")];
    settle();
    expect(out).toEqual([]);
    path = [far("q"), far("q2", OTHER, { steered: true }), last("Done."), web("after")];
    settle();
    expect(out.map(({ conversation }) => conversation)).toEqual(["elsewhere", "talk"]);
  });

  it("is not another bot's, nor for a key nobody can place, nor for someone unknown", () => {
    for (const asked of [far("ask", KEY, { peerAsk: { botId: "b", name: "B" } }), far("forged", "c".repeat(43)), far("who", KEY, { sender: { name: "X" } })]) {
      path = [far("q"), asked, last("Done.")];
      settle();
    }
    expect(out).toEqual([]);
  });

  it("leaves once, however often the end of the turn is told", () => {
    path = [far("q"), last("Done.")];
    sent = ["Done."];
    settle();
    expect(out).toEqual([]);
  });

  it("takes the files of the turn, wherever in it they were attached, and not the ones that are gone", () => {
    path = [far("q"),
      line("f", { text: "", sentInTurn: "t", attachments: [{ kind: "file", path: "/plan.pdf", mime: "application/pdf", name: "plan.pdf" }, { kind: "file", path: "/gone", mime: "x/y", name: "gone" }] } as Partial<Message>),
      line("before", { sentInTurn: "z", attachments: [{ kind: "image", path: "/no.png", mime: "image/png" }] } as Partial<Message>),
      last("Here.", { attachments: [{ kind: "image", path: "/a.png", mime: "image/png" }, { kind: "audio", path: "/n.mp3", mime: "audio/mpeg" }] })];
    settle();
    expect(out[0]!.files).toEqual([
      { ref: "plan.pdf", kind: "document", name: "plan.pdf", mime: "application/pdf", bytes: 7 },
      { ref: "a.png", kind: "image", name: "a.png", mime: "image/png", bytes: 7 },
      { ref: "n.mp3", kind: "audio", name: "n.mp3", mime: "audio/mpeg", bytes: 7 },
    ]);
    path = [far("q"), line("f", { text: "", turnId: "t", attachments: [{ kind: "image", path: "/a.png", mime: "image/png" }] })];
    settle();
    expect(out[1]).toMatchObject({ files: [{ ref: "a.png" }] });
    expect(out[1]!.text).toBeUndefined();
  });

  it("with nothing said sends nothing", () => {
    path = [far("q"), last("  ")];
    settle();
    settle({ turnId: undefined });
    expect([out, told]).toEqual([[], []]);
  });
});

describe("an answer finished while a newer message waits (2027-01-01-17)", () => {
  const ended = (more: object = {}) => make().answerEnded({ ...turn, read: 0, waiting: 1, ...more });
  const story = (more: Partial<Message> = {}) => line("Once upon a time.", { turnId: "t", requestMessageId: "q", ...more });
  const mark = () => { for (const { from } of out) path = path.map((one) => (one.id === from?.message ? { ...one, answerEnded: true } : one)); };

  it("leaves at once, and the turn's last words after it", () => {
    path = [far("q"), far("q2", KEY, { steered: true }), line("let me think", { turnId: "t", requestMessageId: "q" }), story()];
    expect(ended()).toBe("Once upon a time.");
    mark();
    path.push(last("Short."));
    settle();
    expect(out.map(({ text, answering }) => [text, answering])).toEqual([["Once upon a time.", KEY], ["Short.", KEY]]);
  });

  it("goes to whoever wrote what it answers, not to who wrote meanwhile", () => {
    path = [far("q"), far("q2", OTHER, { steered: true }), story()];
    ended();
    path = [far("q"), web("w"), story()].map((one) => (one.id === "w" ? { ...one, steered: true } : one));
    ended();
    expect(out.map(({ conversation }) => conversation)).toEqual(["talk", "talk"]);
    out = [];
    path = [web("q"), far("q2", KEY, { steered: true }), story()];
    ended();
    expect(out).toEqual([]);
  });

  it("answers the newest message it did read", () => {
    path = [web("q"), far("q2", KEY, { steered: true }), far("q3", OTHER, { steered: true }), story()];
    ended({ read: 1 });
    expect(out.map(({ conversation }) => conversation)).toEqual(["talk"]);
  });

  it("stays on the web when whom it answers cannot be told apart", () => {
    path = [far("q"), far("q2", OTHER, { steered: true }), story()];
    expect(ended({ read: 1 })).toBeNull();
    expect(out).toEqual([]);
    path = [far("q"), far("q2", KEY, { steered: true }), story()];
    ended({ read: 1 });
    expect(out).toHaveLength(1);
  });

  it("takes its own files, which the last answer does not send again", () => {
    const file = (name: string) => line(name, { text: "", sentInTurn: "t", attachments: [{ kind: "image", path: `/${name}`, mime: "image/png" }] } as Partial<Message>);
    path = [far("q"), far("q2", KEY, { steered: true }), file("a.png"), story()];
    ended();
    mark();
    path.push(file("b.png"), last("Short."));
    settle();
    expect(out.map(({ files }) => files?.map(({ name }) => name))).toEqual([["a.png"], ["b.png"]]);
  });

  it("is not sent again by the end of a turn that said nothing more, whose failure is told to who waits", () => {
    path = [far("q"), story({ answerEnded: true }), far("q2", OTHER, { steered: true })];
    settle();
    expect(out).toEqual([]);
    settle(failed());
    expect(told).toEqual(["elsewhere bot failed"]);
  });

  it("is nothing while the turn has said nothing since the one before", () => {
    path = [far("q"), story({ answerEnded: true }), far("q2", KEY, { steered: true })];
    expect(ended()).toBeNull();
    expect(out).toEqual([]);
  });
});

describe("one answer to what the same person wrote by two messengers (2027-01-02-16)", () => {
  const where = () => out.map(({ conversation, answering, text }) => [conversation, answering, text]);

  it("leaves by both, each answering what came by it", () => {
    path = [far("old"), last("before", { turnId: "before" }), far("q"), far("q2"), far("q3", OTHER), last("Done.")];
    settle();
    expect(where()).toEqual([["elsewhere", OTHER, "Done."], ["talk", KEY, "Done."]]);
  });

  it("leaves by one alone when the other was answered, by an earlier turn or earlier in this one", () => {
    path = [far("q"), last("before", { turnId: "before" }), far("q2", OTHER), last("Done.")];
    settle();
    expect(where()).toEqual([["elsewhere", OTHER, "Done."]]);
    out = []; replied = [["talk", 5]];
    path = [far("q"), line("story", { turnId: "t", answerEnded: true }), far("q2", OTHER, { steered: true }), last("Done.")];
    settle();
    expect(where()).toEqual([["elsewhere", OTHER, "Done."]]);
  });

  it("reaches who waited since before an answer that was not theirs", () => {
    replied = [["talk", 5]];
    path = [far("q", KEY), far("q2", OTHER, { steered: true }), line("story", { turnId: "t", answerEnded: true }), far("q3", KEY, { steered: true, at: 6 }), last("Done.")];
    settle();
    expect(where()).toEqual([["talk", KEY, "Done."], ["elsewhere", OTHER, "Done."]]);
  });

  it("never leaves by the messenger of somebody else, of another bot, or in a group", () => {
    path = [far("q", KEY, { sender: { name: "Bia", id: personKeyOf("bia") } }), far("q2", OTHER), last("Done.")];
    settle();
    path = [far("q", KEY, { peerAsk: { botId: "b", name: "B" } }), far("q2", OTHER), last("Done.")];
    settle();
    path = [far("q"), far("q2", OTHER), last("Done.")];
    for (const other of ["another", undefined]) createMessengerReply({ ...deps(), ownerOf: (conversation) => (conversation === "talk" ? other : "bot") }).turnSettled(turn);
    // Nor does what was said in a group leave for anywhere else.
    createMessengerReply({ ...deps(), ownerOf: (conversation) => (conversation === "elsewhere" ? undefined : "bot") }).turnSettled(turn);
    expect(out.map(({ conversation }) => conversation)).toEqual(Array(5).fill("elsewhere"));
  });

  it("stays on the web when the last message read was written there", () => {
    path = [far("q"), far("q2", OTHER), web("w"), last("Done.")];
    settle();
    expect(out).toEqual([]);
  });
});

describe("a turn that did not get there", () => {
  it("says so in fixed words, never the error or half an answer", () => {
    path = [far("q"), line("half", { turnId: "t" }), line("e", { kind: "activity", text: undefined, tool: failedTurnTool("Error: secret path /x") })];
    settle(failed());
    settle({ stoppedByPerson: true, ...failed({ interrupted: true }) });
    expect(out).toEqual([]);
    expect(told).toEqual(["talk bot failed", "talk bot stopped"]);
  });

  it("says nothing when it goes on by itself, gave way to a newer message, is internal, or was asked for on the web", () => {
    path = [far("q")];
    settle(failed({ stop: { handoffPath: "/h", cause: "steps" } }));
    settle(failed({ interrupted: true }));
    settle({ internal: true, ...failed() });
    path = [web("w")];
    settle(failed());
    expect(told).toEqual([]);
  });

  it("waits to know whether it goes on with another AI, or once the AI is signed in again, before it says anything", async () => {
    path = [far("q")];
    let known!: (how: "again" | "waits" | null) => void;
    settle({ ...failed(), carriesOn: new Promise((resolve) => { known = resolve; }) });
    path = [web("later")];
    expect(told).toEqual([]);
    known(null);
    await vi.waitFor(() => { expect(told).toEqual(["talk bot failed"]); });
    path = [far("q")];
    settle({ ...failed(), carriesOn: Promise.resolve("again" as const) });
    settle({ ...failed(), carriesOn: Promise.resolve("waits" as const) });
    settle({ ...failed(), carriesOn: Promise.reject(new Error("x")) });
    await vi.waitFor(() => { expect(told).toHaveLength(3); });
    expect(told.slice(1).sort()).toEqual(["talk bot failed", "talk bot waits"]);
  });

  it("of its own accord still answers after other bots' work came back", () => {
    path = [far("q"), last("On it.", { turnId: "first" }), last("All done.")];
    settle({ internal: true });
    expect(out.map(({ text }) => text)).toEqual(["All done."]);
  });
});

describe("a turn the server woke, which nobody there wrote to begin (2026-12-27-97, P9)", () => {
  let began: unknown[];
  /** The turn began at 10: what was written before it was not written for it. */
  const woken = (): MessengerReplyDeps => ({ ...deps(), own: { woken: () => true, older: (_thread, at) => at < 10, toContact: (one) => { began.push(one); } } });
  const answeredAlready = () => [far("q"), last("a", { turnId: "t0" }), last("ANY", { turnId: "t" })];
  beforeEach(() => { began = []; });

  it("is no answer to a contact: it goes as what the bot itself starts", () => {
    contact = true;
    path = answeredAlready().map((one) => (one.id === "q" ? { ...one, sender: undefined } : one));
    createMessengerReply(woken()).turnSettled(turn);
    expect(out).toEqual([]);
    expect(began).toEqual([{ conversation: "talk", bot: "bot", threadId: "main", message: "ANY", text: "ANY" }]);
  });

  it("is no answer to a person either, who is told of it as of anything nobody asked for", () => {
    path = answeredAlready();
    const reply = createMessengerReply(woken());
    reply.turnSettled(turn);
    reply.noteLanded(turn, { path: "/note", mime: "audio/mpeg" });
    expect([out, began]).toEqual([[], []]);
    const said = reply.unasked("main", "t");
    expect([said?.line.id, said?.wrote]).toEqual(["ANY", { conversation: "talk", person: "ana" }]);
  });

  it("names no messenger to tell them in when their last message came by the web", () => {
    path = [far("q"), last("a", { turnId: "t0" }), web("q2"), last("ANY", { turnId: "t" })];
    expect(createMessengerReply(woken()).unasked("main", "t")).toEqual({ line: path.at(-1) });
  });

  it("says nothing there of a turn that failed or was stopped", () => {
    path = answeredAlready();
    createMessengerReply(woken()).turnSettled({ ...turn, ...failed() });
    createMessengerReply(woken()).turnSettled({ ...turn, stoppedByPerson: true });
    expect([told, out]).toEqual([[], []]);
  });

  it("says nothing in a group, and tells nobody of it there", () => {
    owner = undefined;
    path = answeredAlready();
    const reply = createMessengerReply(woken());
    reply.turnSettled(turn);
    expect([out, began, reply.unasked("main", "t")]).toEqual([[], [], null]);
  });

  it.each([
    ["said nothing", [] as Message[]],
    ["failed", [line("broke", { kind: "activity", turnId: "t0" })]],
    ["was stopped by the person", [line("half", { turnId: "t0" })]],
  ])("is no answer to a message whose own turn %s", (_what, left) => {
    contact = true;
    path = [far("q", KEY, { sender: undefined }), ...left, last("LATE")];
    const reply = createMessengerReply(woken());
    reply.turnSettled(turn);
    reply.turnSettled({ ...turn, ...failed() });
    expect([out, told, reply.answered("main")]).toEqual([[], [], null]);
    expect(began).toMatchObject([{ message: "LATE" }]);
  });

  it("still answers who wrote while it ran", () => {
    path = [far("q"), last("a", { turnId: "t0" }), far("again", OTHER, { at: 11 }), last("Here.")];
    createMessengerReply(woken()).turnSettled(turn);
    expect(out.map(({ text }) => text)).toEqual(["Here."]);
  });
});

describe("what one message of someone outside gives the right to", () => {
  const DAY = 24 * 60 * 60_000;
  const theirs = (more: Partial<Message> = {}) => line("q", { role: "user", sendId: messengerSendId(KEY), ...more });
  const said = (id: string, turnId: string, more: Partial<Message> = {}) => line(id, { turnId, turnTerminal: true, ...more });
  let begun: unknown[];
  const run = (more: Partial<SettledReply> = {}, own = true) => createMessengerReply({ ...deps(),
    ...(own ? { own: { woken: () => false, older: () => false, toContact: (one) => { begun.push(one); } } } : {}) }).turnSettled({ ...turn, ...more });
  const texts = () => out.map(({ text }) => text);
  beforeEach(() => { contact = true; begun = []; });

  it("is the notice and one result: what comes after is something the bot starts", () => {
    path = [theirs(), said("I will look.", "a"), last("It weighs 40 kg.")];
    run();
    expect([texts(), begun]).toEqual([["It weighs 40 kg."], []]);
    out = [];
    path = [theirs(), said("I will look.", "a"), said("40 kg.", "b"), last("And it is red.")];
    run();
    expect(out).toEqual([]);
    expect(begun).toEqual([{ conversation: "talk", bot: "bot", threadId: "main", message: "And it is red.", text: "And it is red." }]);
  });

  it("counts a turn once, however many lines it said, and not the turn now ending", () => {
    path = [theirs(), said("one", "a"), line("two", { turnId: "a" }), line("so far", { turnId: "t" }), last("Result.")];
    run();
    expect(texts()).toEqual(["Result."]);
  });

  it("counts a line that names no turn as one of its own", () => {
    path = [theirs(), line("one", {}), line("two", {}), last("Result.")];
    run();
    expect(out).toEqual([]);
  });

  it("is counted anew for each message of theirs", () => {
    path = [theirs(), said("one", "a"), said("two", "b"), line("q2", { role: "user", sendId: messengerSendId(KEY) }), last("Sure.")];
    run();
    expect(texts()).toEqual(["Sure."]);
  });

  it("lasts a day, and whose age cannot be told is past it", () => {
    for (const [at, now, goes] of [[0, DAY, true], [0, DAY + 1, false], [Number.NaN, 0, false]] as const) {
      out = []; begun = []; clock = now;
      path = [theirs({ at }), last("Here.")];
      run();
      expect([out.length, begun.length], `${at} ${now}`).toEqual(goes ? [1, 0] : [0, 1]);
    }
  });

  it("stays on the web with nobody to start it, and says nothing of a failure either", () => {
    path = [theirs(), said("one", "a"), said("two", "b"), last("three")];
    run({}, false);
    make().noteLanded(turn, { path: "/note", mime: "audio/mpeg" });
    path = [theirs(), said("one", "a"), said("two", "b")];
    run(failed());
    expect([out, told]).toEqual([[], []]);
  });

  it("does not hold the person linked, nor a group", () => {
    contact = false;
    path = [far("q"), said("one", "a"), said("two", "b"), last("three")];
    run();
    expect(texts()).toEqual(["three"]);
    out = []; contact = true; owner = undefined;
    path = [theirs(), said("one", "a"), said("two", "b"), last("three")];
    run();
    expect(texts()).toEqual(["three"]);
  });
});
