// What bots start on a channel (spec 2026-12-27-97, section 5): each one asked for, written down and counted before it is in
// the outbox, and counted again as it is about to leave. Security invariant: nothing starts without its line in the audit,
// and only this puts what a bot starts in the outbox.
import { randomUUID } from "node:crypto";

import type { MessengerLink } from "../identity/messengers.ts";
import type { MessengerDb } from "./db.ts";
import type { MessageTemplate, MessengerAbilities } from "./driver.ts";
import type { Gate, Kept } from "./gate.ts";
import type { Outbox, OutItem, Undelivered } from "./outbox.ts";
import { sameTextOf } from "./same-text.ts";
import { openSender } from "./sender.ts";
import { permits, ruleOf, type StartOrigin } from "./start-rule.ts";
import { rendered, saysHowToStop } from "./templates.ts";

const DAY = 86_400_000, MONTH = 30 * DAY;
/** Numbers of ours: no service says how much is too much. */
const PER_MATTER = 2, BETWEEN_MS = DAY, PER_MONTH = 4, AGAIN_MS = 7 * DAY, SAME_TEXTS = 5;
/** When someone outside may be written to, where the server is, by what no person orders. */
const FROM_HOUR = 8, TO_HOUR = 20;
/** How often what waits for a person looks again. */
const LOOK_AGAIN_MS = 5 * 60_000;

/** Why a start waits. `reminder`: too soon after the last on the matter. `insisting`: they had enough without an answer.
 * `day-limit`: the link reached its people of the day. `same-text`: it sent one text to many. `restored`: a backup was put back. */
export type StartWait = "reminder" | "insisting" | "hours" | "day-limit" | "same-text" | "restored";
/** `at`: when it may; none: that depends on someone. */
export type MayStart = { go: true } | { go: false; why: StartWait; at?: number };

interface Counted { contact: string | null; outside: boolean; link: string; matter: string | null; way: StartOrigin["way"]; /** A person said yes to one more. */ again: boolean; perDay: number; /** Of the one asked about: only those before it count. */ before?: number }

export interface StartLimitDeps {
  store: Pick<MessengerDb, "db">;
  /** Whether what bots start by themselves waits for someone to let it, after a backup was put back (restored.ts). */
  restored(): boolean;
}

/** `at`, or the next hour someone outside may be written to. */
export function inHours(at: number): number {
  const day = new Date(at), hour = day.getHours();
  if (hour >= FROM_HOUR && hour < TO_HOUR) return at;
  if (hour >= TO_HOUR) day.setDate(day.getDate() + 1);
  return day.setHours(FROM_HOUR, 0, 0, 0);
}

/** A start that reached someone or still may, and when: one that waits counts from when it should leave. */
export const WENT = `SELECT s.rowid AS row, s.link, s.contact, s.matter, s.id, CASE WHEN o.state IN ('waiting', 'sending') THEN max(o.due_at, s.at) ELSE ifnull(o.settled_at, s.at) END AS time
  FROM starts s LEFT JOIN outbox o ON o.id = s.out WHERE (o.state IS NOT 'failed' OR o.why = 'in-doubt' OR o.sent_ref IS NOT NULL)`;

/** What a bot wrote first to this person and did leave, which is all that told them anything: what still waits told them
 * nothing yet, and `left_as` keeps what failed once the outbox forgot it. */
export const LEFT = `SELECT ifnull(o.settled_at, s.at) AS time, s.left_as, s.matter IS NULL AND s.way = 'order' AS person FROM starts s LEFT JOIN outbox o ON o.id = s.out
  WHERE s.contact = ? AND s.left_as IS NOT 'none' AND o.purpose IS NOT 'notify-user' AND (o.id IS NULL OR o.state = 'sent' OR o.sent_ref IS NOT NULL)`;

/** Nothing that left was ever started to them, so they were never told how to stop. */
export const neverStarted = (db: MessengerDb["db"], contact: string): boolean => !db.prepare(`${LEFT} LIMIT 1`).get(contact);

export function createStartLimits({ store: { db }, restored }: StartLimitDeps) {
  const held = (link: string): "same-text" | null => (db.prepare("SELECT 1 FROM held_links WHERE link = ?").get(link) ? "same-text" : null);

  /** When each person from outside was last written to by the link, in the day before `now`. */
  function peopleOf(link: string, now: number, before: number): Map<string, number> {
    const rows = db.prepare(`SELECT ifnull(contact, id) AS who, max(time) AS last FROM (${WENT} AND s.link = ? AND s.rowid < ? AND o.purpose IS NOT 'notify-user') WHERE time > ? GROUP BY who`).all(link, before, now - DAY);
    return new Map(rows.map(({ who, last }) => [String(who), Number(last)]));
  }

  function mayStart({ contact, outside, link, matter, way, again, perDay, before = Number.MAX_SAFE_INTEGER }: Counted, now: number): MayStart {
    const stopped = held(link);
    if (stopped) return { go: false, why: stopped };
    if (way !== "order" && restored()) return { go: false, why: "restored" };
    if (!outside) return { go: true };

    const answered = Number(db.prepare("SELECT max(ifnull((SELECT last_at FROM contacts WHERE id = ?1), 0), ifnull((SELECT max(i.received_at) FROM inbox i JOIN conversations v ON v.id = i.conversation WHERE v.contact = ?1), 0)) AS at").get(contact)!.at);
    const since = db.prepare(`SELECT matter, time FROM (${WENT} AND s.contact = ? AND s.rowid < ?) WHERE time > ? ORDER BY time`).all(contact, before, answered).map((row) => ({ matter: row.matter, time: Number(row.time) }));
    const onMatter = since.filter((one) => one.matter === matter), lately = since.filter(({ time }) => time > now - MONTH);
    const last = since.at(-1)?.time ?? 0, waits: { why: StartWait; at: number }[] = [];
    if (onMatter.length >= PER_MATTER || lately.length >= PER_MONTH) {
      if (way === "order" && again) waits.push({ why: "insisting", at: last + AGAIN_MS });
      else return { go: false, why: "insisting", ...(onMatter.length >= PER_MATTER ? {} : { at: lately[lately.length - PER_MONTH]!.time + MONTH }) };
    } else if (onMatter.length) waits.push({ why: "reminder", at: onMatter.at(-1)!.time + BETWEEN_MS });

    const people = peopleOf(link, now, before);
    if (!people.has(contact ?? "") && people.size >= perDay) waits.push({ why: "day-limit", at: [...people.values()].sort((one, other) => one - other)[people.size - perDay]! + DAY });

    const longest = waits.filter(({ at }) => at > now).sort((one, other) => other.at - one.at)[0], at = longest?.at ?? now;
    const open = way === "order" ? at : inHours(at);
    return open > now ? { go: false, why: longest?.why ?? "hours", at: open } : { go: true };
  }

  return {
    mayStart,
    /** Of one in the outbox that did not begin to leave: what it waits for now, null when nothing. */
    waits(out: string, link: Pick<MessengerLink, "id" | "permissions" | "start">): { why: StartWait; at: number | null } | null {
      const row = db.prepare("SELECT s.rowid AS row, s.contact, s.matter, s.way, o.purpose FROM starts s JOIN outbox o ON o.id = s.out WHERE s.out = ?").get(out);
      if (!row) return null;
      const now = Date.now();
      // The yes of a person to one more was asked for before it came here.
      const may = mayStart({ contact: row.contact as string | null, outside: row.purpose !== "notify-user", link: link.id, matter: row.matter as string | null, way: row.way as StartOrigin["way"], again: true, perDay: ruleOf(link).perDay, before: Number(row.row) }, now);
      if (may.go) return null;
      return { why: may.why, at: may.at ?? (may.why === "insisting" ? null : now + LOOK_AGAIN_MS) };
    },
    /** How many people from outside the link wrote to first in a day, with those it is about to. */
    today: (link: string): number => peopleOf(link, Date.now(), Number.MAX_SAFE_INTEGER).size,
    held,
    hold: (link: string): void => { db.prepare("INSERT OR IGNORE INTO held_links (link, why, at) VALUES (?, 'same-text', ?)").run(link, Date.now()); },
    /** Someone looked at it, so what went before counts no more as one text. */
    release(link: string): void {
      db.prepare("DELETE FROM same_texts WHERE link = ?").run(link);
      db.prepare("DELETE FROM held_links WHERE link = ?").run(link);
    },
  };
}
export type StartLimits = ReturnType<typeof createStartLimits>;

/** How who ordered it says they know them; `agreed`: they declare the person agreed to get messages, as a service with
 * templates asks. */
export type Relation = "gave" | "dealt" | "agreed";

/** What the audit keeps of a start: who, by which bot and where, and never whom it was to nor what it said. */
export type StartRecord =
  | { event: "started"; origin: StartOrigin; channel: string; bot: string; start: string; /** The row of the contact. */ contact: string; fresh: boolean; relation?: Relation }
  | { event: "settled"; channel: string; bot: string; start: string; state: "sent" | "failed"; why?: Undelivered }
  | { event: "stopped"; channel: string; bot: string; link: string };

export interface StartRequest extends Pick<OutItem, "conversation" | "files" | "from" | "signed"> {
  purpose: "notify-user" | "to-contact";
  bot: string;
  /** The user it is for. */
  person?: string;
  /** From the server's record of the turn (host/messenger-start-origin.ts). */
  origin: StartOrigin | null;
  /** The row of the matter it is about; none: all of those together. */
  matter?: string;
  text: string;
  /** To a contact, the message as whoever ordered it was shown it, with what goes around the text. */
  sends?: string;
  relation?: Relation;
  /** An approved template that is on for the channel, filled: what it says is what leaves, and `text` is left aside. */
  template?: MessageTemplate & { values: Readonly<Record<string, string>> };
  /** The person said yes to one more, to someone who did not answer. */
  again?: true;
  /** To a user, the end of their quiet hours: what waits for it goes as one message. To a contact, the hour whoever ordered it chose. */
  notBefore?: number;
}
/** `never-wrote`: only who wrote once may be written to. */
/** `needs-template`: the service takes no free words from who never heard from them. `template`: it cannot be sent as it
 * is. `no-stop`: the first words to someone have to say how to stop, and it does not. */
export type NotStarted = Kept | StartWait | "never-wrote" | "needs-template" | "template" | "no-stop";

export interface StartDeps {
  store: Pick<MessengerDb, "db" | "transaction" | "open" | "refOf">;
  limits: StartLimits;
  gate: Pick<Gate, "mayLeave">;
  service(channel: string): { can: MessengerAbilities };
  enqueue: Outbox["enqueue"];
  join: Outbox["join"];
  onOutcome: Outbox["onOutcome"];
  /** Whether the person edits or operates the bot now. */
  keeps(person: string, bot: string): boolean;
  /** On the identity audit. What it throws stops the start. */
  record(entry: StartRecord): void;
  /** What goes to a contact: the text with who is writing and how to make it stop (introduction.ts). */
  introduce(asked: { channel: string; contact: string; bot: string; origin: StartOrigin; text: string; at: number; byPerson?: boolean }): string;
  /** A link was stopped for one text to many. */
  stopped(link: MessengerLink): void;
}

export function createStarts({ store, limits, gate, service, enqueue, join, onOutcome, keeps, record, introduce, stopped }: StartDeps) {
  const { db } = store;

  onOutcome(({ id, state, why }) => {
    if (state === "failed") db.prepare("UPDATE starts SET left_as = 'none' WHERE out = ? AND EXISTS (SELECT 1 FROM outbox WHERE id = starts.out AND sent_ref IS NULL)").run(id);
    for (const row of db.prepare("SELECT s.id, s.channel, o.bot FROM starts s JOIN outbox o ON o.id = s.out WHERE s.out = ?").all(id)) record({ event: "settled", channel: String(row.channel), bot: String(row.bot), start: String(row.id), state, ...(why ? { why } : {}) });
  });

  return {
    /** Has a bot write first. `until`: when what waits is due to leave; `at`: when it could be asked for again. */
    start({ conversation, purpose, bot, person, origin, matter: about, text, sends, files, from, signed, again, relation, notBefore, template }: StartRequest): { ok: true; id: string; until?: number } | { ok: false; why: NotStarted; at?: number } {
      const now = Date.now(), matter = about ?? null, no = (why: NotStarted, at?: number) => ({ ok: false as const, why, ...(at === undefined ? {} : { at }) });
      const place = db.prepare("SELECT k.id, k.sealed, k.last_at FROM conversations v JOIN contacts k ON k.id = v.contact WHERE v.id = ?").get(conversation);
      if (!place || origin === null) return no("no-permission");
      if (purpose === "notify-user" && person === undefined) return no("not-linked");
      const leave = gate.mayLeave({ conversation, purpose, bot, ...(person === undefined ? {} : { person }), way: origin.way });
      if (!leave.ok) return no(leave.why === "paced" ? "no-permission" : leave.why);
      const { channel } = leave, link = leave.link!, rule = ruleOf(link), contact = String(place.id), fresh = place.last_at === null;
      if (!permits(rule, origin, (one) => keeps(one, bot))) return no("no-permission");
      const { starts } = service(channel).can;
      if (fresh && (origin.way === "own" || starts === "never")) return no("never-wrote");
      let words = text;
      if (template) {
        const filled = starts === "template" && template.usable === true ? rendered(template, template.values) : null;
        if (filled === null) return no("template");
        if (!saysHowToStop(template.text) && (fresh || (purpose === "to-contact" && neverStarted(db, contact)))) return no("no-stop");
        words = filled;
      } else if (fresh && starts === "template") return no("needs-template");

      const askedFor = purpose === "to-contact" && notBefore !== undefined && notBefore > now ? notBefore : undefined, when = askedFor ?? now;
      const may = limits.mayStart({ contact, outside: purpose !== "notify-user", link: link.id, matter, way: origin.way, again: again === true, perDay: rule.perDay }, when);
      if (!may.go && (may.at === undefined || may.at > when + DAY)) return no(may.why, may.at);

      // A utility template answers what the person asked for; any other, marketing or unknown, is one text by its name.
      const counts = fresh && purpose === "to-contact" && template?.category.toLowerCase() !== "utility";
      const mark = counts ? store.refOf("same-text", template ? `template:${template.name}` : sameTextOf(words, openSender(store, "contact", contact, place.sealed as Uint8Array)?.name)) : null;
      if (mark !== null) {
        db.prepare("DELETE FROM same_texts WHERE at <= ?").run(now - DAY);
        const others = Number(db.prepare("SELECT count(DISTINCT ifnull(s.contact, t.start)) AS n FROM same_texts t LEFT JOIN starts s ON s.id = t.start WHERE t.link = ? AND t.ref = ? AND s.contact IS NOT ?").get(link.id, mark, contact)!.n);
        if (others >= SAME_TEXTS) {
          limits.hold(link.id);
          stopped(link);
          record({ event: "stopped", channel, bot, link: link.id });
          return no("same-text");
        }
      }

      // Compared above, and kept with the matter: the text alone. What leaves has what goes around it, unless it is an approved
      // template, which goes as the service approved it.
      const leaving = purpose === "to-contact" && !template ? sends ?? introduce({ channel, contact, bot, origin, text: words, at: when, byPerson: signed !== undefined }) : words;
      const id = randomUUID();
      record({ event: "started", origin, channel, bot, start: id, contact, fresh, ...(relation ? { relation } : {}) });
      return store.transaction(() => {
        // Of the same way, which is asked about again as it leaves.
        const waiting = notBefore === undefined || files?.length || template ? undefined : db.prepare(`SELECT o.id FROM outbox o JOIN starts s ON s.out = o.id
          WHERE o.conversation = ? AND o.bot = ? AND o.person IS ? AND o.purpose = 'notify-user' AND o.state = 'waiting' AND o.due_at > ? AND s.way = ? ORDER BY o.number DESC LIMIT 1`).get(conversation, bot, person ?? null, now, origin.way);
        const waitsUntil = Math.max(may.go ? 0 : may.at!, notBefore ?? 0);
        const out = waiting && join(String(waiting.id), words) ? String(waiting.id) : enqueue({ conversation, purpose, bot, text: leaving, ...(person === undefined ? {} : { person }), ...(files ? { files } : {}), ...(from ? { from } : {}), ...(signed === undefined ? {} : { signed }), ...(waitsUntil > now ? { waitsUntil } : {}), ...(askedFor === undefined ? {} : { askedFor }) }, template && { name: template.name, language: template.language, values: template.values });
        db.prepare("INSERT INTO starts (id, channel, link, contact, matter, way, by, out, fresh, at, left_as) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(id, channel, link.id, contact, matter, origin.way, origin.way === "own" ? origin.demand : origin.way === "automation" ? origin.automation : origin.person, out, fresh ? 1 : 0, now, purpose === "notify-user" ? "none" : template ? "template" : "free");
        if (mark !== null) db.prepare("INSERT INTO same_texts (link, ref, start, at) VALUES (?, ?, ?, ?)").run(link.id, mark, id, now);
        return { ok: true as const, id: out, ...(waitsUntil > now ? { until: waitsUntil } : {}) };
      });
    },
  };
}
export type Starts = ReturnType<typeof createStarts>;
