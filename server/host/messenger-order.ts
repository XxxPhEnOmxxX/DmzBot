// A person has a bot write first to someone outside (spec 2026-12-27-97, sections 2 and 3): the card that shows them whom,
// where and the exact words, and what their yes does. Security invariants: until the yes nothing is kept but the card, and
// the service is asked nothing; the yes is of who ordered it, for what the card shows, once and for an hour; and where the
// order comes from is the server's record of the turn, never what the model says.
import { randomUUID } from "node:crypto";

import type { OptionCardData } from "../../shared/wire.ts";
import type { TurnRef } from "../../shared/mandate.ts";
import { redactSecretsInText } from "../redact.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";
import type { OutsideSource } from "../turn-taint.ts";
import { userError } from "../user-errors.ts";
import type { NotStarted, Relation } from "../messengers/starts.ts";
import type { StartOrigin } from "../messengers/start-rule.ts";
import { readRecipient, type Reached } from "./messenger-recipient.ts";

type Order = Extract<StartOrigin, { way: "order" }>;
type Request = NonNullable<OptionCardData["startRequest"]>;
export interface OrderTurn extends TurnRef { botId: string }
export interface OrderAsk { to: string; text: string; matter: string; channel?: string; at?: string }
/** Who had a matter opened says it is enough; `to`: of whom, when more than one has that title. */
export interface OrderEnd { close: true; matter: string; to?: string }
/** A channel where this person may have the bot write to people outside now. `finds`: it tells who has a phone. */
export interface Way { channel: string; name: string; finds: boolean }
export interface OrderedStart {
  conversation: string; bot: string; origin: Order; text: string; matter: string; thread: string;
  /** The matter it goes on with; none: a new one. */
  open?: string;
  relation?: Relation;
  notBefore?: number;
  /** The message as the person was shown it, with what goes around the text. */
  sends?: string;
  /** The person said yes to this very message. */
  again?: true;
}

export interface MessengerOrderDeps {
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
  originOf(turn: TurnRef): StartOrigin | null;
  ways(bot: string, person: string): Way[];
  named(channel: string, bot: string, name: string): { conversation: string; name: string; since: number }[];
  /** A matter still open that this person had the bot open there. */
  openMatter(asked: { conversation: string; bot: string; person: string; matter: string }): string | null;
  /** The open matters of this title that this person had this bot open, with whom each is. */
  mine(bot: string, person: string, matter: string): { id: string; name: string }[];
  end(id: string): void;
  /** What the conversation read of outside. */
  readOf(threadId: string): readonly OutsideSource[];
  /** The text as it would leave, with who is writing and how to make it stop. */
  introduce(asked: { conversation: string | null; channel: string; /** Of whom there is no conversation yet to name. */ phone?: string; bot: string; origin: Order; text: string; at: number }): string;
  /** Of someone's own bot that was not told how to introduce itself: the name to suggest, this once. Null: go on. */
  introductionNeeded(bot: string, person: string): string | null;
  reach(asked: { channel: string; bot: string; by: string; phone: string; name?: string }): Promise<Reached>;
  start(asked: OrderedStart): { ok: true; id: string; until?: number } | { ok: false; why: NotStarted; at?: number };
  /** Tells a user of the bot, in their own conversation with it. False: there is none. */
  toUser(asked: { person: string; bot: string; text: string; origin: Order }): boolean;
  /** The key of who answers. */
  personOf(auth: RequestAuth): string | null;
  language(person: string): string | undefined;
}
export interface Told { ok: boolean; text: string }

const CARD = "messenger-start-", OPEN_MS = 3_600_000, TEXT_MAX = 2_000, MATTER_MAX = 120, AHEAD_MS = 30 * 86_400_000;
const RELATIONS = [["gave", "server.messengers.orderGaveContact"], ["dealt", "server.messengers.orderDealt"]] as const satisfies readonly (readonly [Relation, ServerLineKey])[];

type Why = NotStarted | Extract<Reached, { is: "no" }>["why"] | "no-user";
const WHY: Partial<Record<Why, ServerLineKey>> = {
  "not-found": "server.messengers.orderNotFound", unreachable: "server.messengers.orderUnreachable", asked: "server.messengers.orderAsked", blocked: "server.messengers.orderAsked",
  "not-owner": "server.messengers.orderOtherBot", taken: "server.messengers.orderTaken", "day-limit": "server.messengers.orderDayLimit", insisting: "server.messengers.orderInsisting", "same-text": "server.messengers.orderHeld",
  "no-user": "server.messengers.orderNoUser",
};

const digitsOf = (text: string): string => text.replace(/\D/g, "");
/** What the person typed: a line quoted there is of someone else, and so is a file. */
const typedBy = (person: string, lines: readonly Message[]): string[] =>
  lines.filter((line) => line.role === "user" && !line.relayed && !line.peerAsk && line.sender?.id === person).flatMap(({ text = "" }) => text.replace(/<attached-[^>]*>/g, "").split("\n").filter((one) => !/^\s*>/.test(one)));

export function createMessengerOrder(deps: MessengerOrderDeps) {
  const { store } = deps;
  const lineOf = (threadId: string, request: string) => store.messagesFor(threadId).find(({ card }) => card?.requestId === request && card.startRequest);
  const isOpen = ({ card }: Message, asked: Request) => !card!.answered && !card!.dismissed && !card!.expired && Date.now() <= asked.until;
  const say = (person: string, key: ServerLineKey, vars?: Record<string, string>) => serverLine(deps.language(person), key, vars);
  const day = (person: string, at: number, withHour = false) => new Intl.DateTimeFormat(deps.language(person) ?? "en", { dateStyle: "medium", ...(withHour ? { timeStyle: "short" } : {}) }).format(at);
  function notice(threadId: string, person: string, key: ServerLineKey, ok: boolean, vars?: Record<string, string>): void {
    store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${say(person, key, vars)}`, ok } });
  }
  const failed = (threadId: string, person: string, why: Why) => { notice(threadId, person, WHY[why] ?? "server.messengers.orderNotAllowed", false); };

  function subtitleOf(threadId: string, asked: Request): string {
    const { person } = asked, lines = [say(person, "server.messengers.orderTo", { to: [asked.name, asked.phone].filter(Boolean).join(" ") })];
    if (asked.since !== undefined) lines.push(say(person, "server.messengers.orderSince", { date: day(person, asked.since) }));
    lines.push(say(person, "server.messengers.orderBy", { channel: asked.channelName }), say(person, "server.messengers.orderAbout", { matter: asked.matter }));
    if (asked.notBefore !== undefined) lines.push(say(person, "server.messengers.orderAt", { time: day(person, asked.notBefore, true) }));
    if (asked.phone !== undefined && !typedBy(person, store.messagesFor(threadId)).some((text) => digitsOf(text).includes(digitsOf(asked.phone!).slice(-8)))) {
      const from = [...new Set(deps.readOf(threadId).map(({ kind, name }) => name ?? kind))].join(", ");
      lines.push(`${say(person, "server.messengers.orderNotYours")}${from ? ` ${say(person, "server.messengers.orderRead", { from })}` : ""}`);
    }
    return [lines.join("\n"), asked.sends ?? asked.text, ...(asked.phone === undefined ? [] : [say(person, "server.messengers.orderKnows")])].join("\n\n");
  }

  return {
    /** What the model is told. */
    ask(turn: OrderTurn, asking: OrderAsk | OrderEnd): Told {
      const no = (text: string): Told => ({ ok: false, text: `Not done: ${text}` });
      const { botId: bot, threadId } = turn, origin = deps.originOf(turn);
      if (origin?.way !== "order") return no("only a person, asking you in this conversation, can have you write first to someone outside, or close what they had you write about.");
      // Security invariant: a matter is closed only by who had it opened.
      if ("close" in asking) {
        const all = deps.mine(bot, origin.person, asking.matter), to = asking.to?.trim().toLowerCase();
        const found = to === undefined ? all : all.filter(({ name }) => name.toLowerCase() === to);
        if (found.length !== 1) return no(found.length || all.length ? `say of whom (to): ${all.map(({ name }) => name).join(", ")}.` : "you have no matter of that title open for this person.");
        deps.end(found[0]!.id);
        return { ok: true, text: "Closed: what they write from now on is not answered as part of it." };
      }
      const { to, text: given, matter: about, channel: wanted, at } = asking;
      const { person } = origin, meant = readRecipient(to), text = redactSecretsInText(given.trim()), matter = about.replace(/\s+/g, " ").trim();
      if (!meant) return no("give one person: their phone with + and the country, or the name of someone who already talks with you. Never a list.");
      if (!text || text.length > TEXT_MAX) return no(`the message has to have from 1 to ${TEXT_MAX} characters.`);
      if (!matter || matter.length > MATTER_MAX) return no(`the matter has to have from 1 to ${MATTER_MAX} characters.`);
      const notBefore = at === undefined ? undefined : /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(at) ? Date.parse(at) : Number.NaN;
      if (notBefore !== undefined && !(notBefore > Date.now() && notBefore <= Date.now() + AHEAD_MS)) return no("at is a time to come within 30 days, in ISO 8601 with its offset.");

      const ways = deps.ways(bot, person).filter(({ channel, name }) => wanted === undefined || channel === wanted || name.toLowerCase() === wanted.trim().toLowerCase());
      if (!ways.length) return no("you may not write first to people outside by any such channel. Whoever manages the channels can allow it on the web.");
      const byPhone = "phone" in meant, places = byPhone ? ways.filter(({ finds }) => finds).map((way) => ({ way, known: undefined })) : ways.flatMap((way) => deps.named(way.channel, bot, meant.name).map((known) => ({ way, known })));
      if (!places.length) return no(byPhone ? "that service does not find people by phone. You can write only to who already wrote to you there, by their name." : "nobody of that name talks with you there. Ask for their phone, with the country.");
      const [place] = places;
      if (places.length > 1) {
        const names = [...new Set(places.map(({ way }) => way.name))];
        return no(names.length > 1 ? `say which channel: ${names.join(", ")}.` : "more than one person there has that name. Ask for the phone of the right one.");
      }
      const suggested = deps.introductionNeeded(bot, person);
      if (suggested !== null) return no(`first ask them, this once, how you should introduce yourself to people outside: with a name, a sentence of theirs, or nothing. Set their answer in the setting profile.introduction, then ask to send again. You may suggest they have you say you are the assistant of ${suggested}.`);
      const { way, known } = place!, asked: Request = {
        person, bot, channel: way.channel, channelName: way.name, text, matter, until: Date.now() + OPEN_MS,
        ...(known ? { conversation: known.conversation, name: known.name, since: known.since } : { ...(byPhone ? { phone: meant.phone } : {}), ...(meant.name ? { name: meant.name } : {}) }),
        ...(notBefore === undefined ? {} : { notBefore }),
      };

      const open = known && deps.readOf(threadId).length === 0 ? deps.openMatter({ conversation: known.conversation, bot, person, matter }) : null;
      if (known && open !== null) {
        const done = deps.start({ conversation: known.conversation, bot, origin, text, matter, thread: threadId, open, ...(notBefore === undefined ? {} : { notBefore }) });
        if (done.ok) return { ok: true, text: `It ${done.until === undefined ? "is on its way" : `goes at ${new Date(done.until).toISOString()}`}, as part of the matter they opened. They are told here what came of it.` };
        // One more to who did not answer is theirs to say.
        if (done.why !== "insisting") return no(say(person, WHY[done.why] ?? "server.messengers.orderNotAllowed"));
      }
      const waits = store.messagesFor(threadId).some((line) => line.card?.startRequest && isOpen(line, line.card.startRequest) && ["person", "channel", "conversation", "phone", "text", "matter", "notBefore"].every((field) => line.card!.startRequest![field as keyof Request] === asked[field as keyof Request]));
      asked.sends = deps.introduce({ conversation: asked.conversation ?? null, channel: asked.channel, ...(asked.phone === undefined ? {} : { phone: asked.phone }), bot, origin, text, at: notBefore ?? Date.now() });
      if (!waits) store.appendMessage(threadId, { role: "bot", kind: "options", card: {
        title: say(person, "server.messengers.orderTitle", { name: asked.name ?? asked.phone! }), subtitle: subtitleOf(threadId, asked),
        options: known ? [say(person, "server.messengers.orderSend"), say(person, "server.messengers.orderDoNot")] : [...RELATIONS.map(([, key]) => say(person, key)), say(person, "server.messengers.orderStranger")],
        requestType: "question", requestId: `${CARD}${randomUUID()}`, fixedOptions: true, startRequest: asked,
      } });
      return { ok: true, text: "Nothing was sent. The person sees whom it is for and the exact words, and it goes only with their yes. End your turn without repeating the question; they are told here what came of it." };
    },

    /** Null: it is no card of these. */
    async answer({ threadId, requestId, behavior, message = "", auth }: { threadId: string; requestId: string; behavior: string; message?: string; auth: RequestAuth }): Promise<{ status: number; body: Record<string, unknown> } | null> {
      if (!requestId.startsWith(CARD)) return null;
      const line = lineOf(threadId, requestId), card = line?.card, asked = card?.startRequest;
      if (!line || !card || !asked) return null;
      const settle = (change: Partial<OptionCardData>) => { store.patchMessage(threadId, line.id, { card: { ...card, ...change } }); };
      const { person, bot, text, matter } = asked;
      if (deps.personOf(auth) !== person) return { status: 403, body: userError("serverError.messengers.orderRefused") };
      if (!isOpen(line, asked)) {
        if (!card.answered && !card.dismissed && !card.expired) settle({ expired: true, options: [] });
        return { status: 409, body: { error: "The request is no longer open." } };
      }
      const picked = card.options.indexOf(message.trim()), last = card.options.length - 1;
      if (behavior === "deny" || (behavior === "answer" && picked === last)) {
        settle({ answered: "deny", dismissed: true });
        return { status: 200, body: { ok: true, outcome: "denied" } };
      }
      if (behavior !== "answer" || picked < 0) return { status: 400, body: { error: "Pick one of the options." } };
      // Before anything that takes a while: a second yes finds it answered.
      settle({ answered: "answer", answeredText: card.options[picked] });

      const done = { status: 200, body: { ok: true, outcome: "answered" } }, origin: Order = { way: "order", person };
      try {
        if (!deps.ways(bot, person).some(({ channel }) => channel === asked.channel)) { failed(threadId, person, "no-permission"); return done; }
        let conversation = asked.conversation;
        if (conversation === undefined) {
          const reached = await deps.reach({ channel: asked.channel, bot, by: person, phone: asked.phone!, ...(asked.name === undefined ? {} : { name: asked.name }) });
          if (reached.is === "no") { failed(threadId, person, reached.why); return done; }
          if (reached.is === "user") {
            if (deps.toUser({ person: reached.person, bot, text, origin })) notice(threadId, person, "server.messengers.orderToUser", true);
            else failed(threadId, person, "no-user");
            return done;
          }
          ({ conversation } = reached);
        }
        const relation = asked.phone === undefined ? undefined : RELATIONS[picked]?.[0];
        const started = deps.start({ conversation, bot, origin, text, matter, thread: threadId, again: true, ...(asked.sends === undefined ? {} : { sends: asked.sends }), ...(relation ? { relation } : {}), ...(asked.notBefore === undefined ? {} : { notBefore: asked.notBefore }) });
        if (started.ok && started.until !== undefined) notice(threadId, person, "server.messengers.orderWaits", true, { time: day(person, started.until, true) });
        else if (started.ok) notice(threadId, person, "server.messengers.orderGoing", true);
        else failed(threadId, person, started.why);
      } catch (error) {
        console.error(`messengers: an order was not carried out (${error instanceof Error ? error.name : "unknown"})`);
        notice(threadId, person, "server.messengers.orderFailed", false);
      }
      return done;
    },
  };
}
export type MessengerOrder = ReturnType<typeof createMessengerOrder>;
