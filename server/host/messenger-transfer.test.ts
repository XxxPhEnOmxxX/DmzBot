// A conversation of a messenger passed from one bot to another (spec 2026-12-27-84, section 7), over the real registries.
import type { OutsideSource } from "../turn-taint.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MessengerLink } from "../identity/messengers.ts";
import { messengerSendId } from "../messenger-lines.ts";
import { createAttend } from "../messengers/attend.ts";
import { openMessengers } from "../messengers/db.ts";
import { createOwners } from "../messengers/owner.ts";
import { createTrace } from "../messengers/trace.ts";
import { personKeyOf } from "../person-key.ts";
import type { Message } from "../store.ts";
import { createMessengerTransfer, type MessengerTransferDeps } from "./messenger-transfer.ts";

const ANA = personKeyOf("ana"), KEY = "k".repeat(43), LATER = "l".repeat(43);
const NAMES: Record<string, string> = { sales: "Sales", stock: "Estoque", mine: "Ana's own", secret: "Secret" };
let dir: string, db: ReturnType<typeof openMessengers>, thread: Message[], links: MessengerLink[], uses: string[], contact: boolean, held: string | null, queued: { key: string; text: string }[];
let handed: unknown[][], woken: string[], audits: unknown[][], returned: string[], outside: OutsideSource[];

const line = (id: string, more: Partial<Message>): Message => ({ id, at: 0, role: "bot", kind: "text", text: id, ...more }) as Message;
const theirs = (key: string, text: string): Message => line(key, { role: "user", text, sendId: messengerSendId(key), ...(contact ? {} : { sender: { name: "Ana", id: ANA } }) });
const linked = (bot: string, more: Partial<MessengerLink> = {}): MessengerLink => ({ id: `l-${bot}`, channel: "c", to: { bot }, permissions: ["reply-direct"], strangers: true, mandate: null, mandateBy: null, default: false, idleHours: null, ...more });
const owner = () => db.db.prepare("SELECT owner FROM conversations").get()!.owner;
const waiting = () => db.db.prepare("SELECT number, sealed FROM inbox WHERE sealed IS NOT NULL ORDER BY number").all().map((row) => (JSON.parse(db.open("incoming", `inbox/${row.number}`, row.sealed as Uint8Array)!.toString("utf8")) as { passed: Record<string, unknown> }).passed);
function make(from = "sales") {
  db.db.prepare("UPDATE conversations SET owner = ?").run(from);
  const botOf = (one: Pick<MessengerLink, "to">) => ("bot" in one.to ? one.to.bot : null), messengers = { channel: () => ({ id: "c", owner: null }) as never, linksOf: () => links, botOf, linkFor: (_c: string, bot: string) => links.find((one) => botOf(one) === bot) ?? null };
  const deps: MessengerTransferDeps = {
    owners: createOwners(db), conversationOf: createTrace(db).conversationOf, placeOf: () => ({ channel: "c", contact: "rui" }), messengers, nameOf: (bot) => NAMES[bot] ?? null,
    attends: createAttend({ messengers, uses: (_person, bot) => uses.includes(bot), nameOf: (bot) => NAMES[bot] ?? null }), takesStrangers: () => true,
    store: { activePath: () => thread, messagesFor: () => thread, appendMessage: (_thread, one) => { const made = { id: `m${thread.length}`, at: 0, ...one } as Message; thread.push(made); return made; }, patchMessage: (_thread, id, patch) => { Object.assign(thread.find((one) => one.id === id)!, patch); return undefined as never; } },
    personId: (key) => (key === ANA ? "ana" : null), contacts: { has: () => contact, unframed: (text) => text.replace("<<", "").replace(">>", ""), handOver: (...asked) => { handed.push(asked); } },
    personal: (bot) => bot === "mine", takeQueued: () => queued.splice(0), heldBy: () => held, giveBack: (threadId) => { returned.push(threadId); }, readOf: () => outside,
    wake: (conversation) => { woken.push(conversation); }, putOnRecord: (...entry) => { audits.push(entry); }, language: () => undefined,
  };
  return createMessengerTransfer(deps);
}
const byBot = (to: string, bot = "sales") => ({ thread: "t", bot, to, by: { bot } }) as const;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-transfer-")); db = openMessengers(dir);
  links = ["sales", "stock", "mine"].map((bot) => linked(bot)); uses = ["sales", "stock", "mine"]; contact = true; held = null; queued = []; handed = []; woken = []; audits = []; returned = []; outside = [];
  db.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES ('rui', 'c', ?, ?, 1, 1)").run("r".repeat(43), db.seal("contact", "rui", JSON.stringify({ id: "id-rui" })));
  db.db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, pending, last_at) VALUES ('v', 'c', ?, 'direct', 'rui', ?, 0, 1)").run("v".repeat(43), db.seal("conversation", "v", "{}"));
  for (const key of [KEY, LATER]) db.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at) VALUES ('v', ?, 5, 5)").run(key);
  thread = [theirs(KEY, "<<where is my order?>>")];
});
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });

describe("a contact's conversation", () => {
  it("goes to the bot named, with what they wrote and nothing else, and the session is handed over", async () => {
    expect(make().transfer(byBot("estoque"))).toEqual({ ok: true, to: "Estoque" });
    expect(owner()).toBe("stock");
    expect(waiting()).toEqual([{ what: "message", by: "sales", text: "where is my order?" }]);
    expect(handed).toEqual([["c", "rui", "sales", "stock", { bot: "sales" }]]);
    expect([woken, returned]).toEqual([["v"], ["t"]]);
    expect(audits).toEqual([[{ bot: "sales" }, "c", "sales", "stock"]]);
  });

  it("takes along all that the turn has read and what waited for the next, and nothing that was answered", () => {
    thread = [theirs(KEY, "<<old>>"), line("a", { turnTerminal: true }), theirs(LATER, "<<new>>")];
    queued = [{ key: KEY, text: "<<and this>>" }];
    make().transfer(byBot("stock"));
    expect(waiting().map(({ text }) => text)).toEqual(["new", "and this"]);
    thread = [theirs(KEY, "<<old>>"), line("a", { turnTerminal: true })];
    make().transfer(byBot("stock"));
    expect(waiting()).toHaveLength(2);
  });

  it("stays when the bot is not of the channel, may not answer there, is itself or is none", () => {
    links = [linked("sales"), linked("stock", { permissions: [] }), linked("mine", { strangers: false })];
    const { transfer } = make();
    for (const to of ["Secret", "stock", "mine", ""]) expect(transfer(byBot(to)), to).toEqual({ ok: false, why: "no-bot", others: [] });
    expect(transfer(byBot("sales"))).toMatchObject({ ok: false, why: "no-bot" });
    links = [linked("sales"), linked("stock")];
    expect(transfer(byBot("Secret"))).toEqual({ ok: false, why: "no-bot", others: ["Estoque"] });
    expect([owner(), waiting(), handed, woken]).toEqual(["sales", [], [], []]);
  });

  it("is not a bot's to pass on when another has it, and keeps what waited", () => {
    const { transfer } = make("stock");
    queued = [{ key: LATER, text: "x" }];
    expect(transfer(byBot("mine"))).toEqual({ ok: false, why: "not-owner" });
    expect(queued).toHaveLength(1);
  });

  it("is passed on by whoever took its line, and by nobody else", () => {
    held = "p_lia";
    const { transfer } = make();
    expect(transfer({ ...byBot("stock"), by: { person: "p_bo" } })).toEqual({ ok: false, why: "taken", by: "p_lia" });
    expect(transfer(byBot("stock"))).toMatchObject({ ok: false, why: "taken" });
    expect(transfer({ ...byBot("stock"), by: { person: "p_lia" } })).toMatchObject({ ok: true });
    expect(returned).toEqual(["t"]);
  });

  it("is of no messenger when the last message was written elsewhere", () => {
    thread = [theirs(KEY, "x"), line("w", { role: "user", text: "typed here", sendId: "web-1" })];
    expect(make().transfer(byBot("stock"))).toEqual({ ok: false, why: "not-here" });
  });
});

describe("a linked person's conversation", () => {
  beforeEach(() => { contact = false; thread = [theirs(KEY, "I bought a crate"), line("a", { text: "Noted: one crate.", turnTerminal: true }), theirs(LATER, "Ask stock how much it weighs")]; });

  it("ends no session, and takes along a summary of what was said before, of at most 1,200 bytes", () => {
    thread.unshift(line("long", { role: "user", text: "word ".repeat(2_000) }));
    outside = [{ kind: "line" }, { kind: "email" }];
    expect(make().transfer(byBot("stock"))).toMatchObject({ ok: true });
    const [{ summary, ...message }] = waiting() as [Record<string, string>];
    expect(message).toEqual({ what: "message", by: "sales", text: "Ask stock how much it weighs", read: [{ kind: "line" }, { kind: "email" }] });
    expect(summary).toContain("Noted: one crate.");
    expect(summary).not.toContain("how much it weighs");
    expect(Buffer.byteLength(summary!)).toBeLessThanOrEqual(1_200);
    expect(handed).toEqual([]);
  });

  it("does not go to a bot they may not use", () => {
    uses = ["sales"];
    expect(make().transfer(byBot("stock"))).toEqual({ ok: false, why: "no-bot", others: [] });
  });

  it("asks them first when the bot is their own, and what they pick decides the summary, once", () => {
    const { transfer, answered } = make("mine");
    expect(transfer(byBot("stock", "mine"))).toEqual({ ok: true, asked: true });
    expect(owner()).toBe("mine");
    const card = thread.at(-1)!.card!;
    expect(card).toMatchObject({ requestType: "question", fixedOptions: true, options: [expect.any(String), expect.any(String)] });
    expect(transfer(byBot("stock", "mine")), "asked again it is the same question").toEqual({ ok: true, asked: true });
    expect(thread.filter((one) => one.card)).toHaveLength(1);
    expect(answered({ threadId: "t", requestId: "other", behavior: "answer", message: "x" })).toBeNull();
    expect(answered({ threadId: "t", requestId: card.requestId!, behavior: "answer", message: "whatever" })).toMatchObject({ status: 400 });
    expect(answered({ threadId: "t", requestId: card.requestId!, behavior: "answer", message: card.options[1] })).toMatchObject({ status: 200 });
    expect(owner()).toBe("stock");
    expect(waiting()).toEqual([{ what: "message", by: "mine", text: "Ask stock how much it weighs" }]);
    expect(thread.at(-1)!.card!.answered).toBe("answer");
    expect(answered({ threadId: "t", requestId: card.requestId!, behavior: "answer", message: card.options[0] })).toMatchObject({ status: 409 });
  });

  it("takes the summary of their own bot with their yes", () => {
    const { transfer, answered } = make("mine");
    transfer(byBot("stock", "mine"));
    const card = thread.at(-1)!.card!;
    answered({ threadId: "t", requestId: card.requestId!, behavior: "answer", message: card.options[0] });
    expect(waiting()[0]!.summary).toContain("Noted: one crate.");
  });
});
