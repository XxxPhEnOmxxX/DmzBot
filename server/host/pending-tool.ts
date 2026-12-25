// Answering by talking to the agent what an automation left waiting (ADR 0021, 6; 2026-12-14-28). A no applies at once.
// A yes takes a turn with nothing from outside in it and then the responsible's own yes on a card: without it the yes
// would be the model saying the person said so. It holds for that run and that action (server/host/mandate.ts).
// Security invariants: only the responsible, in their own turn in their private conversation with the automation's bot;
// never a turn nobody watches, handed-on work or a room; everything is checked again at the card's answer.
import type { OptionCardData } from "../../shared/wire.ts";
import type { TurnRef } from "../../shared/mandate.ts";
import { newId } from "../contracts.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { Store } from "../store.ts";
import type { AutomationItem } from "./automation-authority.ts";
import type { MandateHost } from "./mandate.ts";
import type { PendingAction } from "./mandate-store.ts";

export interface PendingTurn extends TurnRef { actor?: string }
/** A bot's trigger request as parsed (trigger-tools.ts). */
type Asked =
  | { kind: "schedule"; proposal: { action: string; routineId?: string } }
  | { kind: "webhook"; operation: { action: string; webhookId?: string } }
  | { kind: "app"; operation: { action: string; triggerId?: string } };

export interface PendingToolDeps {
  mandates: Pick<MandateHost, "pendings" | "answer">;
  item(id: string): AutomationItem | undefined;
  /** Whether this person's Automations list shows it. */
  sees(auth: RequestAuth, id: string): boolean;
  unattended(turn: PendingTurn): boolean;
  ownLineOf(threadId: string, generation: string): string | null;
  askersOf(threadId: string, generation: string): readonly string[];
  privateTo(threadId: string): string | null;
  inRoom(threadId: string): boolean;
  /** Whether the turn read content from outside (server/turn-taint.ts). Absent: nothing is allowed. */
  readOutside?: (threadId: string) => boolean;
  language(threadId: string): string | undefined;
  personOf(auth: RequestAuth): string | undefined;
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
}

type Result = { status: number; body: Record<string, unknown> };
const no = (status: number, error: string): Result => ({ status, body: { error } });
const CLASS_LINES = {
  "send-pay": "server.automations.mandate.send", write: "server.automations.mandate.write",
  delete: "server.automations.mandate.delete", "grant-access": "server.automations.mandate.grant",
} as const satisfies Record<string, ServerLineKey>;

/** The responsible as of now, of a wait of an automation that is still theirs. The screen's route asks the same. */
export function mayAnswer(pending: PendingAction, item: AutomationItem | undefined, person: string | undefined): boolean {
  return Boolean(person) && pending.responsible === person && item?.createdBy === person;
}

export function createPendingTool(deps: PendingToolDeps) {
  // ponytail: kept in memory, so a restart expires the open cards; the person asks again.
  const open = new Map<string, { person: string; pending: string; automation: string; threadId: string }>();

  /** This turn's own person, when it may answer a wait of this automation; null otherwise. */
  function answering(turn: PendingTurn, automation: string): string | null {
    const person = turn.actor, askers = deps.askersOf(turn.threadId, turn.generation), item = deps.item(automation);
    if (!person || deps.unattended(turn) || deps.ownLineOf(turn.threadId, turn.generation) !== person || askers.length !== 1 || askers[0] !== person) return null;
    if (deps.inRoom(turn.threadId) || deps.privateTo(turn.threadId) !== person) return null;
    return item && (item.botIds ?? [item.botId]).includes(turn.botId) ? person : null;
  }

  function close(threadId: string, requestId: string, more: Partial<OptionCardData>): void {
    open.delete(requestId);
    const message = deps.store.messagesFor(threadId).find((one) => one.card?.requestId === requestId);
    if (message?.card) deps.store.patchMessage(threadId, message.id, { card: { ...message.card, ...more } });
  }

  function ask(turn: PendingTurn, id: string, allow: boolean): Result {
    const pending = deps.mandates.pendings().find((one) => one.id === id);
    if (!pending) return no(404, "No action waits with that id. Call trigger_info with the automation's trigger_id to see what waits.");
    const automation = pending.subject.id, item = deps.item(automation), person = answering(turn, automation);
    if (!person || !mayAnswer(pending, item, person)) return no(403, "Only the responsible person answers this, asking for it themselves in their private conversation with this automation's bot.");
    if (pending.state !== "waiting") return no(409, "This was already answered, or waited too long.");
    if (!allow) {
      return deps.mandates.answer(pending.id, false, person) ? { status: 200, body: { state: "refused" } } : no(409, "This was already answered, or waited too long.");
    }
    if (!deps.readOutside || deps.readOutside(turn.threadId)) return no(403, "This turn may have read content from outside, so it can't allow this. Ask again in a new message, or use Automations.");
    for (const [requestId, older] of open) if (older.pending === id) close(older.threadId, requestId, { expired: true, options: [] });
    const requestId = newId();
    open.set(requestId, { person, pending: id, automation, threadId: turn.threadId });
    const line = (key: ServerLineKey, params?: Record<string, string>) => serverLine(deps.language(turn.threadId), key, params);
    deps.store.appendMessage(turn.threadId, {
      role: "bot", kind: "options",
      card: {
        requestId, tool: "trigger", options: ["Confirm", "Cancel"], fixedOptions: true, pendingRequest: { automation },
        title: line("server.automations.pending.title", { name: item!.name }),
        // Already redacted as it was recorded (server/host/mandate.ts); the call's arguments are never kept.
        subtitle: line("server.automations.pending.what", { what: line(CLASS_LINES[pending.cls as keyof typeof CLASS_LINES] ?? CLASS_LINES.write), action: pending.target ? `${pending.tool} → ${pending.target}` : pending.tool }),
      },
    });
    return { status: 201, body: { state: "asks" } };
  }

  return {
    answering,
    /** Null when the request does not answer a wait. */
    fromTool(request: Asked, turn: PendingTurn): Result | null {
      const [action, id] = request.kind === "schedule" ? [request.proposal.action, request.proposal.routineId]
        : request.kind === "webhook" ? [request.operation.action, request.operation.webhookId] : [request.operation.action, request.operation.triggerId];
      return action === "allow" || action === "deny" ? ask(turn, id ?? "", action === "allow") : null;
    },

    /** Null when no card of this kind has this id. */
    answer({ threadId, requestId, behavior, auth }: { threadId: string; requestId: string; behavior: string; auth: RequestAuth }): Result | null {
      const card = deps.store.messagesFor(threadId).find((one) => one.card?.requestId === requestId)?.card;
      if (!card?.pendingRequest) return null;
      if (behavior !== "allow" && behavior !== "deny") return no(400, "Answer with Confirm or Cancel.");
      const settled = (outcome: "allowed-once" | "rejected", alreadySettled = false): Result => ({ status: 200, body: { ok: true, outcome, alreadySettled } });
      if (card.answered || card.dismissed || card.expired) return settled(card.answered === "allow" ? "allowed-once" : "rejected", true);
      const asked = open.get(requestId);
      if (!asked || asked.threadId !== threadId) {
        close(threadId, requestId, { expired: true, options: [] });
        return settled("rejected");
      }
      if (deps.personOf(auth) !== asked.person) return no(403, "Only the person who asked for this can answer this card.");
      // Cancel leaves the action waiting: the person did not say no to it, only not yes here.
      if (behavior === "deny") {
        close(threadId, requestId, { answered: "deny" });
        return settled("rejected");
      }
      const pending = deps.mandates.pendings().find((one) => one.id === asked.pending);
      if (!pending || !mayAnswer(pending, deps.item(asked.automation), asked.person) || !deps.sees(auth, asked.automation) || !deps.mandates.answer(pending.id, true, asked.person)) {
        close(threadId, requestId, { expired: true, options: [] });
        return settled("rejected");
      }
      close(threadId, requestId, { answered: "allow" });
      return settled("allowed-once");
    },
  };
}
