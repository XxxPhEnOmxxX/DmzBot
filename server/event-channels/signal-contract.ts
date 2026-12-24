// What every event from inside DmzBot goes through, whoever makes it: one door, one answer. The tool, the clock of a
// question and the end of a run only know these types (the door itself is `emit` in store.ts).

import type { FullWhy } from "./receipts.ts";

/** Security: `subject` is the keyed reference the run or the conversation holds. A bot never says it. */
interface About { channel: string; subject: string; /** Of the call, the run or the question: the same one never counts twice. */ id: string }

/** `type` and `fields`: as the bot wrote them, checked by the door. `thread` and `run`: the conversation and the run whose turn
 * is calling, as the server knows them, for the door to tell whether the subject is still that bot's. */
export interface BotSignal extends About { by: "bot"; thread: string; run: string; type: string; fields: Readonly<Record<string, unknown>> }
/** `entry`: which of the registry's. Its type is the one the flow gave it, and its fields those the subject keeps. */
export interface ServerSignal extends About { by: "server"; entry: string }
export type Signal = BotSignal | ServerSignal;

/** `not-yours`: the subject is open, and is no longer that of the turn that is calling: it was passed on, or a rule took it
 * to another bot. */
export const SIGNAL_REFUSALS = ["channel-off", "not-declared", "no-subject", "closed", "not-yours", "unknown-field", "missing-field", "bad-value", "too-long"] as const;
export type SignalRefusal = (typeof SIGNAL_REFUSALS)[number];

/** What came of it. Only "refused" and "repeated" count nothing against the subject's limit. */
export type SignalEffect =
  | { is: "woke"; slot: string }
  /** Woke nobody yet: a limit of the channel, of its slot or of the subject, or that of events from inside, has room again
   * then. `why`: which one. The notice is stored as held, so `due` does not tell of it: whoever calls the door does. */
  | { is: "held"; slot: string; until: number; why: FullWhy }
  /** The rules chose a destination where no bot can answer, not even later: nothing changed, and the subject stays where
   * it was. */
  | { is: "nobody"; slot: string }
  /** The channel only watches. */
  | { is: "would-wake"; slot: string }
  | { is: "state"; set: "noted" | "silenced" | "open" | "closed" }
  /** No rule took it, the subject is silenced, or a field a rule needs was not there: `why` as in the channel's log. */
  | { is: "ignored"; why: string }
  | { is: "repeated" }
  /** `field`: as the bot named it. */
  | { is: "refused"; why: SignalRefusal; field?: string };

/** `cancelled`: queued runs that must not start, as in `Applied`. */
export interface Emitted { effect: SignalEffect; cancelled: string[] }

/** Whether some rule dealt with it. False: its author has to hear of what made it. */
export const handled = ({ is }: SignalEffect): boolean => is === "woke" || is === "state" || is === "repeated";
