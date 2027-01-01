// What was kept of the calls in a group becomes turns (spec 2026-12-27-96, sections 5, 7 and 8), one at a time for each bot.
// Security invariants: whether the bot is in the group, who is blocked and who may use the bot are asked again as a turn is
// handed over; what one person asked never goes in the turn of another.
import type { Blocks } from "./blocks.ts";
import { batchOf } from "./group-batches.ts";
import type { MessengerDb } from "./db.ts";
import type { IncomingMedia, Sender } from "./driver.ts";
import { answererOf, callsOf, createEndless, type GroupCall, type Reach } from "./group-calls.ts";
import type { Standing } from "./group-intake.ts";
import { numberingOf } from "./group-moves.ts";
import type { Entry } from "./intake.ts";
import { shownName } from "./sender.ts";
import type { createWho } from "./who.ts";

export interface CalledInGroup {
  key: string;
  /** The service's own, for the answer to quote; not there when it came by an id the group no longer goes by. */
  id?: string;
  at: number;
  /** Their number in the group, and what they are shown as. */
  member: number;
  name: string | null;
  linked: boolean;
  text: string;
  quoted?: { name: string | null; text?: string; media?: readonly IncomingMedia[] };
  /** The key of what it answers, so that deleting that one reaches what is quoted here. */
  quotedKey?: string;
  media?: readonly IncomingMedia[];
  forwarded: boolean;
}
/** `before`: what was said there and not read yet, none of it asking anything. */
export interface ReceivedInGroup { channel: string; conversation: string; bot: string; reach: Reach; messages: CalledInGroup[]; before?: CalledInGroup[] }
/** What was said there with nobody calling: nobody asked anything, and nothing is answered. */
export type ReadInGroup = Pick<ReceivedInGroup, "channel" | "conversation" | "bot" | "messages">;

export interface GroupHooks {
  /** Whether a bot was let into a group, and what it reads there. */
  standing(conversation: string): Standing | null;
  nameOf(bot: string): string | null;
  /** Whether that person may use the bot by this channel. */
  uses(channel: string, person: string, bot: string): boolean;
  /** Whether a turn of the bot runs or waits in this group. */
  busy(conversation: string, bot: string): boolean;
  /** Whether a person took over what the bot says there, so that they answer and not the bot. */
  taken(conversation: string, bot: string): boolean;
  /** As `Deliver` of a direct conversation. */
  deliver(item: ReceivedInGroup): Promise<void>;
  /** As `deliver`, of a batch of a group that is followed. */
  read(item: ReadInGroup): Promise<void>;
  /** The service said something of the group that may let the bot be told it reads it. */
  readable?(conversation: string): void;
  /** Who wrote a message of the group deleted it (group-blocks.ts). */
  deleted?(conversation: string, key: string): void;
  /** Whether somebody ever decided on this group. */
  decided(conversation: string): boolean;
  /** The bot is no longer in it. What waits there is forgotten after this; when it throws, it is told again. */
  left(conversation: string): void;
  /** The same, since the service made it one with another group that somebody had decided on. */
  joined(conversation: string): void;
  /** The bot was put back in one it was out of. */
  back(conversation: string): void;
  /** What the service says of the group is another thing now. */
  changed(): void;
  /** Nobody decided on this group yet, and the bot was just found in it. In the transaction that makes it. */
  pending(conversation: string): void;
  /** The bot rests from someone it was answering without end. */
  endless(conversation: string): void;
  /** How often a busy bot is looked at. */
  pollMs?: number;
}

export interface GroupRoundsDeps {
  store: Pick<MessengerDb, "db" | "transaction" | "refOf">;
  blocks: Pick<Blocks, "about">;
  who: Pick<ReturnType<typeof createWho>, "memberOf" | "linkedTo">;
  hooks: GroupHooks;
  spaceOf(channel: string): string;
  /** What waits, with the changes of each message in it. */
  waiting(conversation: string): Entry[];
  forget(rows: Entry["rows"]): void;
  unwanted?(conversation: string, keys: readonly string[]): void;
  stopped(): boolean;
}

const POLL_MS = 1_000, MOST = 20, BATCH = { size: 50, minutes: 30 };
type Call = GroupCall & { entry: Entry; said: CalledInGroup };

export function createGroupRounds({ store: { db, transaction, refOf }, blocks, who, hooks, spaceOf, waiting, forget, unwanted, stopped }: GroupRoundsDeps) {
  const endless = createEndless();
  /** A member of a group is not known outside it, so who it is there is not who is blocked in the channel. */
  const memberIn = (group: string, { id }: Sender) => refOf(`member/${group}`, id);
  const blocked = (channel: string, { id, phone, passing }: Sender): boolean => { const { asked, admin } = blocks.about(channel, refOf(spaceOf(channel), id), phone, passing); return asked !== null || admin; };

  function callOf(channel: string, group: string, bots: readonly string[], entry: Entry): Call | null {
    const { news, ref: key } = entry.first;
    if (news.is !== "message" || entry.gone || blocked(channel, news.from)) return null;
    const text = (entry.text ?? "").trim(), { quoted, media } = news, by = refOf(`conversation/${channel}`, news.conversation.id);
    if (!text && !media?.length) return null;
    const answers = news.replyTo === undefined ? undefined : db.prepare("SELECT bot FROM outbox WHERE conversation = ? AND sent_ref = ?").get(group, refOf(numberingOf({ db }, group, by), news.replyTo));
    const bot = answererOf({ text, answered: (answers?.bot as string | null | undefined) ?? null }, bots, hooks.nameOf);
    if (bot === null) return null;
    const known = who.linkedTo(channel, news.from), person = known !== null && hooks.uses(channel, known, bot) ? known : null;
    if (person === null && endless.rests(group, memberIn(group, news.from))) return null;
    const { label, name } = who.memberOf(group, news.from, news.at, known !== null), saidBefore = quoted?.text?.trim();
    return {
      key, bot, person, entry,
      said: {
        key, ...(numberingOf({ db }, group, by) === numberingOf({ db }, group) ? { id: news.id } : {}), at: news.at, member: label, name, linked: person !== null, text, forwarded: news.forwarded, ...(media?.length ? { media } : {}),
        ...(quoted && (saidBefore || quoted.media?.length) && !(quoted.from && blocked(channel, quoted.from))
          ? { ...(news.replyTo === undefined ? {} : { quotedKey: refOf(numberingOf({ db }, group, by), news.replyTo) }), quoted: { name: shownName(quoted.from?.name ?? "") || null, ...(saidBefore ? { text: saidBefore } : {}), ...(quoted.media?.length ? { media: quoted.media } : {}) } } : {}),
      },
    };
  }

  /** One not called for, as the bot reads it; null when there is nothing of it to read. */
  function heard(channel: string, group: string, bot: string, { first: { news, ref: key }, text: said, gone }: Entry): CalledInGroup | null {
    if (gone || news.is === "delete" || blocked(channel, news.from)) return null;
    const text = (said ?? "").trim(), media = news.is === "message" ? news.media : undefined;
    if (!text && !media?.length) return null;
    const known = who.linkedTo(channel, news.from), { label, name } = who.memberOf(group, news.from, news.at, known !== null);
    return { key, at: news.at, member: label, name, linked: known !== null && hooks.uses(channel, known, bot), text, forwarded: news.is === "message" && news.forwarded, ...(media?.length ? { media } : {}) };
  }
  const heardAll = (channel: string, group: string, bot: string, entries: readonly Entry[]): CalledInGroup[] =>
    transaction(() => entries.flatMap((entry) => heard(channel, group, bot, entry) ?? []));
  const rowsOf = (entries: readonly Entry[]) => entries.flatMap(({ rows }) => rows);
  /** So that what was chosen is chosen again after a stop. */
  const choose = (rows: Entry["rows"]) => transaction(() => {
    const mark = db.prepare("UPDATE inbox SET batch = ? WHERE number = ? AND sealed IS NOT NULL");
    for (const row of rows) mark.run(rows[0]!.number, row.number);
  });

  return {
    /** Someone wrote there, whether or not it is kept. */
    spoke: (group: string, from: Sender): void => { endless.spoke(group, memberIn(group, from)); },

    waits: (group: string): boolean => waiting(group).length > 0,

    /** Deals with some of it: how long to wait before the rest, or null. Rejects for all of it to come again. */
    async round(group: string): Promise<number | null> {
      const all = waiting(group), channel = String(db.prepare("SELECT channel FROM conversations WHERE id = ?").get(group)!.channel), standing = hooks.standing(group), bots = standing?.is === "active" ? standing.bots : [];
      const letGo = (entries: readonly Entry[]) => {
        unwanted?.(group, entries.flatMap(({ first }) => (first.news.is === "message" ? first.ref : [])));
        forget(entries.flatMap(({ rows }) => rows));
      };
      const reads = standing?.is === "active" && standing.mode !== "called" ? standing.batch ?? BATCH : null;
      // Of a group that is no longer followed, what nobody called for is not read.
      const unfollowed = reads ? [] : all.filter(({ first }) => first.later), here = all.filter((entry) => !unfollowed.includes(entry));
      if (unfollowed.length) letGo(unfollowed);
      // Chosen before the server stopped: the same again, so what was handed over is known by its keys.
      const chosen = here.filter(({ first }) => first.batch !== null), pool = chosen.length ? chosen : here, unread = pool.filter(({ first }) => first.later);
      const calls: Call[] = [], nothing: Entry[] = [];
      transaction(() => {
        for (const entry of pool.filter(({ first }) => !first.later)) {
          const call = callOf(channel, group, bots, entry);
          if (call) calls.push(call); else nothing.push(entry);
        }
      });
      if (nothing.length) letGo(nothing);
      if (!calls.length) {
        const [bot] = bots;
        if (!reads || !bot || !unread.length) return null;
        const batch = chosen.length ? { is: "read" as const, take: unread.length }
          : batchOf(unread.map(({ first, text, gone }) => ({ receivedAt: first.receivedAt, worth: !gone && Boolean(text?.trim() || (first.news.is === "message" && first.news.media?.length)) })), reads, Date.now());
        if (batch.is === "none") return null;
        if (batch.is === "wait") return batch.ms;
        const entries = unread.slice(0, batch.take);
        if (batch.is === "drop") { letGo(entries); return 0; }
        if (hooks.busy(group, bot)) return hooks.pollMs ?? POLL_MS;
        choose(rowsOf(entries));
        const messages = heardAll(channel, group, bot, entries);
        if (messages.length) await hooks.read({ channel, conversation: group, bot, messages });
        if (!stopped()) forget(rowsOf(entries));
        return stopped() ? null : 0;
      }
      const turn = callsOf(calls).find(({ bot }) => !hooks.busy(group, bot));
      if (!turn) return hooks.pollMs ?? POLL_MS;

      const { bot, reach } = turn, taken = turn.messages.slice(0, MOST), rows = [...taken.flatMap(({ entry }) => entry.rows), ...rowsOf(unread)];
      choose(rows);
      const before = heardAll(channel, group, bot, unread);
      await hooks.deliver({ channel, conversation: group, bot, reach, messages: taken.map(({ said }) => said), ...(before.length ? { before } : {}) });
      if (stopped()) return null;
      forget(rows);
      if ("outsider" in reach && !hooks.taken(group, bot)) {
        const members = new Set(taken.flatMap(({ entry: { first: { news } } }) => memberIn(group, news.from)));
        if ([...members].filter((member) => endless.answered(group, member)).length) hooks.endless(group);
      }
      return null;
    },
  };
}
