// The pace that protects the number: what the bot starts goes slowly, to few people it never wrote to, and not at all
// while WhatsApp has the account under a limit. An answer never waits. Every number here is our choice or common
// practice: WhatsApp publishes none, and no pace makes a message that nobody asked for safe.
import { randomUUID } from "node:crypto";

import type { Outgoing } from "../driver.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Someone it wrote to longer ago than this, and who never wrote, is new again. */
const REMEMBERED = 30 * DAY;
/** What the first day of a number allows, of `newPerDay`. */
const FIRST_DAY = 2;

export interface PaceLimits {
  /** Between two messages, drawn. */
  gapMs: readonly [least: number, most: number];
  /** To one person. */
  perHour: number;
  /** People never written to, in any 24 hours, once the number is warm. */
  newPerDay: number;
  /** The days it takes to get there. */
  warmDays: number;
}
export const PACE: PaceLimits = { gapMs: [30_000, 60_000], perHour: 4, newPerDay: 20, warmDays: 14 };

/** WhatsApp's warnings of its own quota: none, the first, or the last before it refuses. `until`: when its cycle ends. */
export interface CapStatus { level: 0 | 1 | 2; until: number | null }

export interface PaceDeps {
  /** Of the account (`DriverContext.account`): pairing the same number again starts nothing over. */
  notebook: { read(): Buffer | null; write(value: Buffer): void };
  limits(): PaceLimits;
  /** Whether that person wrote to this account at some time: they are not new. */
  knows(conversation: string): boolean;
  now?(): number;
  random?(): number;
}

interface Kept {
  v: 1;
  /** The first day of the account here. */
  since: number;
  /** The last time seen, for a clock that goes back. */
  seen: number;
  /** What went in the last hour, the newest last. `drawn`: where the wait after it falls, from 0 to 1. */
  recent: { id: string; to: string; at: number; drawn: number }[];
  /** When each person who had not written was first written to. */
  begun: Record<string, number>;
  /** Who was asked about and found, to the question in `begun` that counted them. */
  sought: Record<string, string>;
  cap: CapStatus;
  locked: number;
}

export function createPace({ notebook, limits, knows, now = Date.now, random = Math.random }: PaceDeps) {
  const read = (): Kept => {
    const kept = notebook.read();
    const found = kept && JSON.parse(kept.toString()) as Kept;
    if (found) return { ...found, sought: found.sought ?? {} };
    const fresh: Kept = { v: 1, since: now(), seen: now(), recent: [], begun: {}, sought: {}, cap: { level: 0, until: null }, locked: 0 };
    write(fresh);
    return fresh;
  };
  const write = (state: Kept) => { notebook.write(Buffer.from(JSON.stringify(state))); };
  let state = read();

  /** Now, with the past where it was from here: a clock that went back frees nothing, and holds nothing for longer. The
   * dates that WhatsApp gave stay as they are. */
  function tick(): number {
    const at = now(), back = state.seen - at;
    if (back > 0) {
      state = { ...state, since: state.since - back, recent: state.recent.map((one) => ({ ...one, at: one.at - back })), begun: Object.fromEntries(Object.entries(state.begun).map(([to, when]) => [to, when - back])) };
      write(state = { ...state, seen: at });
    }
    state.seen = at;
    return at;
  }

  const capped = (at: number): 0 | 1 | 2 => (state.cap.until !== null && at >= state.cap.until ? 0 : state.cap.level);
  /** `day`: from 1, the first of the account. */
  function newOn(day: number, at: number): number {
    const { newPerDay, warmDays } = limits(), first = Math.min(FIRST_DAY, newPerDay);
    const warm = day >= warmDays ? newPerDay : first + Math.floor((newPerDay - first) * (day - 1) / (warmDays - 1));
    return capped(at) === 1 ? Math.floor(warm / 2) : warm;
  }

  /** How long until one more person can be new. */
  function untilNew(at: number): number {
    const begun = Object.values(state.begun).filter((when) => when > at - DAY).sort((a, b) => b - a), day = Math.floor((at - state.since) / DAY) + 1, allowed = newOn(day, at);
    if (begun.length < allowed) return 0;
    const tomorrow = state.since + day * DAY, older = allowed > 0 ? begun[allowed - 1]! + DAY : Infinity;
    // With no day in sight, the limit is asked for again: it may be changed.
    return Math.min(older, tomorrow) - at;
  }

  return {
    /** Whether it may go now. Security: when it may, it counts from here on, before anybody knows whether it left, so
     * neither a stop in the middle nor two at once go faster. Another attempt of the same message counts nothing more. */
    may(message: Outgoing): { go: true } | { go: false; afterMs: number } {
      if (message.reply) return { go: true };
      const at = tick(), { gapMs: [least, most], perHour } = limits(), { conversation: to, id } = message;
      const recent = state.recent.filter((one) => one.at > at - HOUR), last = state.recent.at(-1), counted = recent.some((one) => one.id === id);
      const theirs = recent.filter((one) => one.to === to), unwritten = state.begun[to] === undefined && !knows(to);
      // A question stands for its start for a day only: kept for longer, starts asked about on many days would go at once.
      const asked = state.sought[to], askedAt = asked === undefined ? undefined : state.begun[asked];
      const paid = unwritten && askedAt !== undefined && askedAt > at - DAY, isNew = unwritten && !paid;
      const waits = [
        state.locked - at,
        capped(at) === 2 ? (state.cap.until === null ? HOUR : state.cap.until - at) : 0,
        last && last.id !== id ? last.at + least + Math.floor(last.drawn * (most - least)) - at : 0,
        !counted && theirs.length >= perHour ? (theirs.at(-perHour)?.at ?? at) + HOUR - at : 0,
        isNew ? untilNew(at) : 0,
      ];
      const afterMs = Math.max(...waits);
      if (afterMs > 0) return { go: false, afterMs };
      if (counted && last?.id === id) return { go: true };
      const begun = Object.fromEntries(Object.entries(state.begun).filter(([, when]) => when > at - REMEMBERED));
      if (paid) delete begun[asked!];
      if (unwritten) begun[to] = at;
      const sought = Object.fromEntries(Object.entries(state.sought).filter(([who, question]) => who !== to && begun[question] !== undefined));
      write(state = {
        ...state, begun, sought,
        recent: [...recent.filter((one) => one.id !== id), { id, to, at, drawn: random() }],
      });
      return { go: true };
    },
    /** One phone asked about: a person sought out, counted before it is asked, so that asking is no way to tell which
     * numbers exist. Null when nobody more may be sought now. `found`: the conversation it turned out to be, whose start
     * within the day then counts nothing more. */
    seek(): { found(to: string): void } | null {
      const at = tick();
      if (state.locked > at || capped(at) === 2 || untilNew(at) > 0) return null;
      const asked = `?${randomUUID()}`;
      write(state = { ...state, begun: { ...state.begun, [asked]: at } });
      return {
        found(to) {
          write(state = { ...state, sought: { ...state.sought, [to]: asked } });
        },
      };
    },
    /** What keeps the bot from starting anything now, whoever it is to; null, nothing does. */
    limit(): { until: number | null } | null {
      const at = tick(), full = capped(at) === 2, locked = state.locked > at ? state.locked : 0;
      if (!full) return locked ? { until: locked } : null;
      return { until: state.cap.until === null ? null : Math.max(state.cap.until, locked) };
    },
    /** What WhatsApp says of its quota now. */
    cap(status: CapStatus): void {
      tick();
      write(state = { ...state, cap: status });
    },
    /** WhatsApp refused to start conversations until then. Never made shorter: insisting before it is what loses the number. */
    lock(until: number): void {
      tick();
      write(state = { ...state, locked: Math.max(state.locked, until) });
    },
  };
}
export type Pace = ReturnType<typeof createPace>;
