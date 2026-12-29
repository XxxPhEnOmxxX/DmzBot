// The one way from one line of work to another (ADR 0034). Security invariants: whoever is not of a line reaches it only
// as an operator of its bot, asked at each use, with the use on record before it happens; what cannot be told is no; and
// what an operator is given is read by them alone, so a turn others read the answer of never reaches across.
import { botOperator, personOperator, type OperatorKey } from "../../shared/bot-operators.ts";
import type { Line, LineSession } from "./lines.ts";

/** `person`: a person's key. `thread`: the conversation of the turn that asks; absent on the web. */
export interface Asker { person?: string; bot?: string; thread?: string }
/** `demand`: changes what is owed in it (demands/commands.ts). */
export type LineAction = "read" | "guide" | "pause" | "resume" | "cancel" | "take" | "return" | "demand";
export type Reach = { ok: true } | { ok: false };

/** Only a person takes a line over, and on the web, where they can answer in it. */
const ON_THE_WEB: ReadonlySet<LineAction> = new Set(["take", "return"]);

export interface LineAccessDeps {
  line(id: string): Line | null;
  /** The line a conversation is of, for this bot. */
  ofThread(threadId: string, botId: string): string | null;
  /** What a person may do with a line on the web without being an operator: "act" on their own or their room's, "read" an
   * item of who chats with the bot. */
  uses(person: string, line: Line): "act" | "read" | "none";
  /** Whether this is what a person's own bot talks in a group or with someone from outside, which they read and no more. */
  owns?(person: string, line: Line): boolean;
  isOperator(botId: string, who: OperatorKey): boolean;
  /** Whether nobody else reads this conversation: the person's own, or the one of the bot's link. */
  privateTo(threadId: string, who: OperatorKey): boolean;
  /** Where the work of each session of a line entered, when it was handed on from another: LineSession's `rootLine`. */
  roots?(line: string): readonly (string | null)[];
  /** Throws when it cannot be written. */
  record(who: OperatorKey, line: Line, action: LineAction): void;
  log?(line: string): void;
}

export function createLineAccess({ line, ofThread, uses, owns, isOperator, privateTo, roots, record, log = console.error }: LineAccessDeps) {
  const keyOf = ({ person, bot }: Asker): OperatorKey | null => (bot !== undefined ? botOperator(bot) : person !== undefined ? personOperator(person) : null);

  /** Whether they operate the bot from where they ask. Says nothing of one line, and records nothing. */
  function operates(who: Asker, botId: string): boolean {
    const key = keyOf(who);
    return key !== null && isOperator(botId, key) && (who.thread === undefined ? who.bot === undefined : privateTo(who.thread, key));
  }

  /** What is allowed with nothing recorded, since it crosses no line. */
  function within(who: Asker, one: Line, action: LineAction): "own" | "item" | null {
    // The conversation of a link is of the line of whoever granted it, and the bot that asks there is not them.
    if (who.bot !== undefined) return null;
    if (who.thread !== undefined) return ofThread(who.thread, one.bot) === one.id && !ON_THE_WEB.has(action) ? "own" : null;
    const use = who.person === undefined ? "none" : uses(who.person, one);
    return use === "act" && !ON_THE_WEB.has(action) ? "own" : use === "read" && action === "read" ? "item" : null;
  }

  /** Security invariant: on the web alone, so no turn of theirs brings what someone from outside wrote into another line. */
  const own = (who: Asker, one: Line): boolean => who.person !== undefined && who.bot === undefined && who.thread === undefined && owns?.(who.person, one) === true;

  const reads = (who: Asker, one: Line): boolean => within(who, one, "read") !== null || operates(who, one.bot) || own(who, one);

  /** Security invariant: work handed on from another line is read by who reads that one too, and by nobody on the web once
   * it is gone. The turns of its own line always do. */
  function opens(who: Asker, one: Line, { rootLine }: Pick<LineSession, "rootLine">): boolean {
    if (rootLine === null || rootLine === one.id || (who.thread !== undefined && within(who, one, "read") === "own")) return true;
    const from = line(rootLine);
    return from !== null && reads(who, from);
  }
  /** It has nothing but what they may not read. */
  function closed(who: Asker, one: Line): boolean {
    const from = roots?.(one.id) ?? [];
    return from.length > 0 && !from.some((rootLine) => opens(who, one, { rootLine }));
  }

  /** As what they may do this, with nothing recorded: for what is refused or changes nothing. */
  function allows(who: Asker, id: string, action: LineAction): "own" | "item" | "operator" | "owner" | null {
    const one = line(id), plain = one && within(who, one, action);
    if (one && closed(who, one)) return null;
    if (!one || plain === "own") return plain;
    if (action === "read" && own(who, one)) return "owner";
    return operates(who, one.bot) && !(ON_THE_WEB.has(action) && who.thread !== undefined) ? "operator" : plain;
  }

  function reachLine(who: Asker, id: string, action: LineAction): Reach {
    const as = allows(who, id, action);
    if (as !== "operator" && as !== "owner") return { ok: as !== null };
    try {
      record(keyOf(who)!, line(id)!, action);
      return { ok: true };
    } catch (error) {
      log(`a line of work was not reached, since its use could not be recorded: ${error instanceof Error ? error.message : String(error)}`);
      return { ok: false };
    }
  }

  return {
    reachLine,
    allows,
    operates,
    opens,
    /** Whether a list may tell them this line is there, and where it stands. */
    shows: (who: Asker, one: Line): boolean => reads(who, one) && !closed(who, one),
  };
}

export type LineAccess = ReturnType<typeof createLineAccess>;
