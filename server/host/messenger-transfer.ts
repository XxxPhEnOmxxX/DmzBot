// A conversation of a messenger passed from one bot to another (spec 2026-12-27-84, section 7), by the bot that has it or
// by a person on the web. Security invariants: only to a bot of the same channel that whoever writes there may talk with,
// asked as for any message (messengers/attend.ts); of a contact goes the final state of the session and never its notes;
// and of what a person said to their own bot goes nothing but the message, unless they say so themselves.
import type { OutsideSource } from "../turn-taint.ts";
import { randomUUID } from "node:crypto";

import { liveCardKind } from "../../shared/live-approval.ts";
import { deterministicSummary } from "../compaction-summary.ts";
import type { ReplayEntry } from "../context-rebuild.ts";
import { messengerKeyOf } from "../messenger-lines.ts";
import type { Attend, AttendDeps } from "../messengers/attend.ts";
import type { PassedOn } from "../messengers/intake.ts";
import type { Owners } from "../messengers/owner.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { serverLine, type LineLanguage } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";

/** Who passes it on. `person`: their key. */
export type PassedBy = { bot: string } | { person: string };
/** `summary`: of a personal bot's conversation, whether its person lets one go with it; absent: they were not asked. */
export interface TransferAsk { thread: string; bot: string; to: string; by: PassedBy; summary?: boolean }
export type Transferred =
  | { ok: true; to: string }
  /** Its person has to say first whether a summary goes with it. */
  | { ok: true; asked: true }
  | { ok: false; why: "not-here" | "not-owner" | "back-and-forth" }
  | { ok: false; why: "taken"; by: string }
  /** `others`: the names it could go to. */
  | { ok: false; why: "no-bot"; others: string[] };

export interface MessengerTransferDeps {
  owners: Pick<Owners, "ownerOf" | "refusal" | "move">;
  conversationOf(key: string): string | null;
  placeOf(conversation: string): { channel: string; contact: string } | null;
  messengers: Pick<AttendDeps["messengers"], "linksOf" | "botOf">;
  attends(conversation: { channel: string; owner: string | null }, person: string | null, text: string): Attend;
  /** Whether whoever opened this link to strangers may still have it open. */
  takesStrangers(link: string): boolean;
  nameOf(botId: string): string | null;
  personId(key: string): string | null;
  store: Pick<Store, "activePath" | "messagesFor" | "appendMessage" | "patchMessage">;
  contacts: {
    has(threadId: string): boolean;
    /** What they wrote, out of the block the bot read it in. */
    unframed(text: string): string;
    /** Ends the session with the first bot as handed over, and opens the other's from it. */
    handOver(channel: string, contact: string, from: string, to: string, by: PassedBy): void;
  };
  /** Whether it is some person's own bot. */
  personal(botId: string): boolean;
  /** What came by a messenger and waits for a turn there, taken out of that queue. */
  takeQueued(botId: string, threadId: string): { key: string; text: string }[];
  /** The key of whoever took the line of this conversation over. */
  heldBy(botId: string, threadId: string): string | null;
  giveBack(threadId: string): void;
  /** What this conversation read of outside, or of another line. */
  readOf(threadId: string): readonly OutsideSource[];
  wake(conversation: string): void;
  /** Throws when it cannot be written. */
  putOnRecord(by: PassedBy, channel: string, from: string, to: string): void;
  language: LineLanguage;
}

const SUMMARY_BYTES = 1_200;
const CARD = /^messenger-pass-[0-9a-f-]{36}-(.+)$/;
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim().replace(/^@/, "");

export function createMessengerTransfer(deps: MessengerTransferDeps) {
  const { owners, store, contacts, nameOf } = deps;

  /** Whom they may go on with: the bots of the channel that would answer them. */
  function others(channel: string, person: string | null, from: string): string[] {
    const bots = deps.messengers.linksOf(channel).map((link) => deps.messengers.botOf(link, person ?? undefined));
    return [...new Set(bots)].filter((bot): bot is string => {
      if (bot === null || bot === from) return false;
      const answer = deps.attends({ channel, owner: bot }, person, "");
      return "bot" in answer && answer.bot === bot && answer.by === "owner" && answer.as === (person === null ? "contact" : "person") && (person !== null || deps.takesStrangers(answer.link));
    });
  }

  function summaryOf(before: readonly Message[]): string | undefined {
    const said: ReplayEntry[] = before.flatMap(({ id, role, kind, text }) => (kind === "text" && text?.trim() ? [{ id, role: role === "user" ? "user" as const : "assistant" as const, text: redactSecretsInText(text) }] : []));
    return said.length ? deterministicSummary(said, SUMMARY_BYTES) : undefined;
  }

  /** `path`: the conversation as it was when it was asked for. */
  function pass({ thread, bot, to, by, summary }: TransferAsk, path: readonly Message[]): Transferred {
    const read = path.findLast((line) => line.role === "user" && ("bot" in by || (!line.relayed && !line.peerAsk)));
    const key = read && !read.relayed && !read.peerAsk ? messengerKeyOf(read.sendId) : null, conversation = key === null ? null : deps.conversationOf(key), place = conversation === null ? null : deps.placeOf(conversation);
    const person = read?.sender?.id === undefined ? null : deps.personId(read.sender.id);
    if (conversation === null || !place || (person === null && (read!.sender || !contacts.has(thread)))) return { ok: false, why: "not-here" };
    const holder = deps.heldBy(bot, thread);
    if (holder !== null && !("person" in by && by.person === holder)) return { ok: false, why: "taken", by: holder };
    const kind = "bot" in by ? "bot" : "person", refused = owners.refusal(conversation, bot, kind);
    if (refused) return { ok: false, why: refused };

    const open = others(place.channel, person, bot), wanted = plain(to), named = open.filter((one) => one === to || (wanted !== "" && plain(nameOf(one) ?? "") === wanted)), [other] = named;
    if (other === undefined || named.length > 1) return { ok: false, why: "no-bot", others: open.flatMap((one) => nameOf(one) ?? []) };
    const own = person !== null && deps.personal(bot);
    if (own && kind === "bot" && summary === undefined) { ask(thread, other, person); return { ok: true, asked: true }; }

    // What no turn has answered yet: read by the one that goes on, or still in its queue.
    const from = path.findLastIndex((line) => line.turnTerminal === true) + 1, unread = path.slice(from).flatMap((line) => {
      const asked = line.role === "user" && !line.relayed && !line.peerAsk ? messengerKeyOf(line.sendId) : null;
      return asked === null ? [] : [{ key: asked, text: line.text ?? "", id: line.id }];
    });
    const first = path.findIndex(({ id }) => id === unread[0]?.id), before = first < 0 ? path : path.slice(0, first);
    const told = person !== null && (own ? summary === true : true) ? summaryOf(before) : undefined, sources = person === null ? [] : deps.readOf(thread), marks = sources.length ? { read: [...sources] } : {};
    const passed = [...unread, ...deps.takeQueued(bot, thread)].map(({ key: asked, text }, at) => ({
      key: asked, what: "message", by: bot, text: person === null ? contacts.unframed(text) : text, ...(at === 0 && told !== undefined ? { summary: told } : {}), ...marks,
    } satisfies { key: string } & PassedOn));
    // On record before it happens: what cannot be written down is not done.
    deps.putOnRecord(by, place.channel, bot, other);
    const moved = owners.move({ conversation, from: bot, to: other, by: kind, passed });
    if (moved !== "moved") return { ok: false, why: moved };
    if (person === null) contacts.handOver(place.channel, place.contact, bot, other, by);
    deps.giveBack(thread);
    deps.wake(conversation);
    return { ok: true, to: nameOf(other) ?? "" };
  }

  const openCard = (thread: string, to: string) => store.messagesFor(thread).find(({ card }) => card?.requestId !== undefined && CARD.exec(card.requestId)?.[1] === to && liveCardKind(card) !== null);
  /** The card is the question, and keeps what was asked: a stop of the server loses neither. */
  function ask(thread: string, to: string, person: string): void {
    if (openCard(thread, to)) return;
    const language = deps.language(person), name = nameOf(to) ?? "";
    store.appendMessage(thread, { role: "bot", kind: "options", card: {
      title: serverLine(language, "server.messengers.passTitle", { name }), subtitle: serverLine(language, "server.messengers.passAsk", { name }),
      options: [serverLine(language, "server.messengers.passWith"), serverLine(language, "server.messengers.passWithout")], requestType: "question", requestId: `messenger-pass-${randomUUID()}-${to}`, fixedOptions: true,
    } });
  }

  /** The conversation of the message the turn there answers, whoever has it by now; null when it is of no messenger. */
  function asked(threadId: string): { conversation: string; key: string } | null {
    const read = store.activePath(threadId).findLast((line) => line.role === "user"), key = read && !read.relayed && !read.peerAsk ? messengerKeyOf(read.sendId) : null, conversation = key === null ? null : deps.conversationOf(key);
    return conversation === null ? null : { conversation, key: key! };
  }

  return {
    asked,
    /** The same, only while the bot has it. */
    answering(threadId: string, botId: string): { conversation: string; key: string } | null {
      const from = asked(threadId);
      return from && owners.ownerOf(from.conversation) === botId ? from : null;
    },
    transfer: (asked: TransferAsk): Transferred => pass(asked, store.activePath(asked.thread)),

    /** The answer to that question, by whoever may answer the card. Null: it is no card of these. */
    answered({ threadId, requestId, behavior, message = "" }: { threadId: string; requestId: string; behavior: string; message?: string }): { status: number; body: Record<string, unknown> } | null {
      const to = CARD.exec(requestId)?.[1], line = to === undefined ? undefined : store.messagesFor(threadId).find(({ card }) => card?.requestId === requestId), card = line?.card;
      if (to === undefined || !line || !card) return null;
      if (liveCardKind(card) === null) return { status: 409, body: { error: "The request is no longer open." } };
      const settle = (done: object) => { store.patchMessage(threadId, line.id, { card: { ...card, ...done } }); };
      if (behavior === "deny") { settle({ answered: "deny", dismissed: true }); return { status: 200, body: { ok: true, outcome: "denied" } }; }
      const picked = card.options.indexOf(message.trim());
      if (behavior !== "answer" || picked < 0) return { status: 400, body: { error: "Pick one of the options." } };
      const path = store.activePath(threadId), at = path.findIndex(({ id }) => id === line.id), key = path.slice(0, at).findLast(({ role }) => role === "user")?.sendId;
      const conversation = deps.conversationOf(messengerKeyOf(key) ?? ""), bot = conversation === null ? null : owners.ownerOf(conversation);
      settle({ answered: "answer", answeredText: card.options[picked] });
      const done: Transferred = bot === null ? { ok: false, why: "not-here" } : pass({ thread: threadId, bot, to, by: { bot }, summary: picked === 0 }, path.slice(0, at));
      if (!done.ok) store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${serverLine(undefined, "server.messengers.passFailed", { name: nameOf(to) ?? "" })}`, ok: false } });
      return { status: 200, body: { ok: true, outcome: "answered" } };
    },
  };
}
export type MessengerTransfer = ReturnType<typeof createMessengerTransfer>;
