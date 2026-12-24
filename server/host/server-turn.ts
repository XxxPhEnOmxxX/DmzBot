// Who may act on the whole server through a bot in server mode (2026-12-17-01): the setup check, the app's settings, the
// server's look and the offer to switch models. Security invariant: decided again on every call, from the server's own
// records, never from a permission or a verdict kept from earlier in the turn.
//
// Stricter than what the internal route asks (internal-turn-gate.ts): a bot's handed-on work and, once routines record
// their author, a routine carry a person's permissions, and neither is that person asking here.
import { respondsForBot } from "../bot-responsibility.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { DecisionActor } from "../decision-log.ts";
import type { ActingLine } from "./acting-person.ts";

/** "request": not the person's own request here. "conversation": others may read the answer. */
export type ServerTurnRefusal = "server-request" | "server-conversation" | "server-permission";

type Turn = { botId: string; threadId: string; generation: string; roomHandoffId?: string; externalRuntime?: unknown };
type Request = { messageId?: string; automation?: unknown; automationRunId?: string; origin?: { kind: string; person?: string } };

export interface ServerTurnDeps {
  /** Whoever asked for the turn (turn-actor.ts). */
  actorOf(threadId: string, generation: string): string | null;
  /** internalTurnGate.holds: what the asker and the bot's owner both hold now. */
  holds(capability: { botId: string; actor?: string }): (permission: Permission) => boolean;
  privateTo(threadId: string): string | null;
  inRoom(threadId: string): boolean;
  /** actingPeople.requester: null once anyone else's words joined the turn. */
  requester(threadId: string, generation: string): string | null;
  direct(threadId: string): Request | undefined;
  lines(threadId: string): readonly ActingLine[];
  /** The person who owns the bot (shared/bot-owner.ts); null for a bot nobody owns. */
  ownerOf(botId: string): string | null;
  /** Whether the person may still use the server. */
  active(person: string): boolean;
  nameOf(person: string): string | null;
}

export type ServerTurn = ReturnType<typeof createServerTurn>;

export function createServerTurn(deps: ServerTurnDeps) {
  /** The asker, when this conversation is theirs alone; null when anyone else may read what is said here. */
  const reader = (turn: Turn): string | null => {
    const actor = deps.actorOf(turn.threadId, turn.generation);
    return actor && !deps.inRoom(turn.threadId) && deps.privateTo(turn.threadId) === actor ? actor : null;
  };

  const askedHere = (turn: Turn, actor: string): boolean => {
    const request = deps.direct(turn.threadId);
    if (turn.roomHandoffId || turn.externalRuntime || !request || request.automation !== undefined || request.automationRunId) return false;
    if (request.origin?.kind !== "user" || request.origin.person || deps.requester(turn.threadId, turn.generation) !== actor) return false;
    const line = deps.lines(turn.threadId).find((one) => one.id === request.messageId);
    return Boolean(line && line.role === "user" && !line.peerAsk && line.sender?.id === actor);
  };

  const refusal = (turn: Turn): ServerTurnRefusal | null => {
    const actor = deps.actorOf(turn.threadId, turn.generation);
    if (!actor) return "server-request";
    if (!reader(turn)) return "server-conversation";
    if (!deps.holds({ botId: turn.botId, actor })("server.manage")) return "server-permission";
    return askedHere(turn, actor) ? null : "server-request";
  };

  /** The person, when they own the bot that runs, or answer for its group, and asked for this themselves in their own private conversation; else
   * null (2026-12-17-32). A colleague, a room, a routine and a webhook are each null. */
  const ownBot = (turn: Turn): string | null => {
    const actor = reader(turn);
    return actor && (deps.ownerOf(turn.botId) === actor || respondsForBot(actor, turn.botId)) && deps.active(actor) && askedHere(turn, actor) ? actor : null;
  };

  /** The person, when they asked for this themselves in their own private conversation, owning the bot or not; else null
   * (2026-12-18-07). What they may then do is the permission check's own; a colleague, a room, a routine and a webhook are
   * each null. */
  const asker = (turn: Turn): string | null => {
    const actor = reader(turn);
    return actor && askedHere(turn, actor) ? actor : null;
  };

  return {
    refusal,
    ownBot,
    asker,
    /** Whose turn it is, when the conversation is theirs alone. */
    person: reader,
    may: (turn: Turn): boolean => refusal(turn) === null,
    /** Whether a value may be said here; which values is the internal route's own permission check. */
    shows: (turn: Turn): boolean => reader(turn) !== null,
    /** Who the decision log names for a change the turn made. */
    decidedBy(turn: Turn): DecisionActor | undefined {
      const actor = deps.actorOf(turn.threadId, turn.generation);
      return actor ? { kind: "session", sessionId: "", userId: actor, label: deps.nameOf(actor) ?? actor } : undefined;
    },
  };
}
