// What someone may do with a line of work besides reading it (ADR 0034). Who may is access.ts's to say, and what holds
// a line hold.ts's. An operator's act is on record before it happens; one that would change nothing is not, and does not.
import type { Asker, LineAction, Reach } from "./access.ts";
import type { LineHolds } from "./hold.ts";
import { botOperator, personOperator, type OperatorKey } from "../../shared/bot-operators.ts";
import type { Line } from "./lines.ts";

export type LineAct = Exclude<LineAction, "read" | "demand">;
/** `missing`: no such line for them. `here`: from a conversation of the line itself, which the pause would leave with nobody to ask to go on. `taken`: `by` another operator has it. `room`: its people do this in the room. */
export type ActResult = { ok: true; changed: boolean } | { ok: false; why: "missing" | "no-words" | "no-session" | "room" | "here" } | { ok: false; why: "taken"; by: string };

/** Who a line's guidance is from: an operator, the person whose line it is in their own words, or a bot's turn. */
export type GuideFrom = "operator" | "person" | "bot";
export interface Guidance { line: Line; thread: string; text: string; who: Asker; how: GuideFrom }

export interface LineActionsDeps {
  line(id: string): Line | null;
  /** As `reachLine`, with nothing recorded. */
  allows(who: Asker, line: string, action: LineAction): "own" | "operator" | "owner" | "item" | null;
  reachLine(who: Asker, line: string, action: LineAction): Reach;
  holds: Pick<LineHolds, "paused" | "pause" | "resume" | "take" | "giveBack" | "takenBy">;
  /** Its conversations that did not end and that they may read, the one to speak in last. */
  openSessions(line: Line, who: Asker): string[];
  working(botId: string, threadId: string): boolean;
  /** The conversation waits for work it handed to a teammate or a room. */
  handedOn(threadId: string): boolean;
  /** Ends the running turn alone, for an operator to go on in its place: what it handed on goes on. */
  takeOver(botId: string, threadId: string, person?: string): Promise<void>;
  /** Ends the running turn and what was handed on, as a person's Stop does. */
  stop(botId: string, threadId: string, person?: string): Promise<void>;
  /** Ends a session of work, so what comes next opens another. */
  end(threadId: string, person: string | undefined, by: OperatorKey): void;
  holdRoom(line: Line, held: boolean): void;
  guide(words: Guidance): Promise<void> | void;
  /** The bot may start turns in it again: what waited goes on. */
  released(line: Line): void;
  /** Messages that waited for a turn go into the conversation as they are. */
  flush(botId: string, threads: readonly string[]): void;
  /** For the record of what happens in each line. */
  acted?(line: Line, action: LineAct, who: Asker, thread: string | null): void;
}

/** Whose act it is: with nobody known behind the turn, the bot's own. */
export const doneBy = ({ person, bot }: Asker, own: string): OperatorKey => (bot !== undefined ? botOperator(bot) : person !== undefined ? personOperator(person) : botOperator(own));

export function createLineActions(deps: LineActionsDeps) {
  const { holds } = deps, DONE: ActResult = { ok: true, changed: true }, SAME: ActResult = { ok: true, changed: false }, MISSING: ActResult = { ok: false, why: "missing" };
  const stays = ({ origin }: Line): boolean => origin === "person" || origin === "room";

  /** `session`: the conversation to guide in, when the line has several. From one of its own, only the others are reached,
   * and guidance goes to one at work unless `session` says which. */
  return async function act(who: Asker, id: string, action: LineAct, text = "", session?: string): Promise<ActResult> {
    const line = deps.line(id), may = line && deps.allows(who, id, action);
    if (!line || may === null) return MISSING;
    const { bot } = line, room = line.origin === "room", inside = may === "own" && who.thread !== undefined, open = deps.openSessions(line, who).filter((thread) => thread !== who.thread), said = text.trim();
    const reached = (): boolean => deps.reachLine(who, id, action).ok;
    const done = (thread: string | null = null): ActResult => { deps.acted?.(line, action, who, thread); return DONE; };

    switch (action) {
      case "pause": {
        if (inside) return { ok: false, why: "here" };
        if (holds.paused(id)) return SAME;
        if (!reached()) return MISSING;
        if (room) deps.holdRoom(line, true);
        else holds.pause(id);
        return done();
      }
      case "resume": {
        if (!holds.paused(id)) return SAME;
        if (!reached()) return MISSING;
        if (room) deps.holdRoom(line, false);
        else holds.resume(id);
        deps.released(line);
        return done();
      }
      case "cancel": {
        const busy = (thread: string): boolean => deps.working(bot, thread) || deps.handedOn(thread);
        const threads = stays(line) ? open.filter(busy) : open;
        if (!threads.length) return SAME;
        if (!reached()) return MISSING;
        for (const thread of threads) {
          if (busy(thread)) await deps.stop(bot, thread, who.person);
          if (!stays(line)) deps.end(thread, who.person, doneBy(who, bot));
        }
        return done(threads.at(-1));
      }
      case "guide": {
        if (!said) return { ok: false, why: "no-words" };
        if (room) return { ok: false, why: "room" };
        const thread = session === undefined ? (inside ? open.findLast((one) => deps.working(bot, one)) : open.at(-1)) : open.find((one) => one === session);
        if (thread === undefined) return { ok: false, why: "no-session" };
        if (!reached()) return MISSING;
        await deps.guide({ line, thread, text: said, who, how: may === "operator" ? "operator" : who.thread === undefined ? "person" : "bot" });
        return done(thread);
      }
      case "take": {
        if (room) return { ok: false, why: "room" };
        const now = holds.takenBy(id)?.person;
        if (now !== undefined) return now === who.person ? SAME : { ok: false, why: "taken", by: now };
        if (who.person === undefined || !reached()) return MISSING;
        holds.take(id, who.person);
        for (const thread of open) if (deps.working(bot, thread)) await deps.takeOver(bot, thread, who.person);
        deps.flush(bot, open);
        return done();
      }
      case "return": {
        if (holds.takenBy(id) === null) return SAME;
        if (!reached()) return MISSING;
        holds.giveBack(id);
        deps.released(line);
        return done();
      }
    }
  };
}

export type LineActions = ReturnType<typeof createLineActions>;
