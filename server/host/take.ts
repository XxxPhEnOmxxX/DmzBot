// Taking another person's automation over (ADR 0027): from the screen, or asked of the bot, which only posts a card.
// Security invariants: it takes the permission, edit on the bot and seeing it at least in summary; by talking, only the
// person's own attended turn in their private conversation asks, only they answer, and everything is checked again at
// the answer. The former author's mandate never comes along (host/automation-authority.ts, `claim`).
import type { OptionCardData } from "../../shared/wire.ts";
import type { TurnRef } from "../../shared/mandate.ts";
import { newId } from "../contracts.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { Store } from "../store.ts";
import type { AutomationAuthority, AutomationKind, Editor } from "./automation-authority.ts";

export interface TakeTurn extends TurnRef { actor?: string }
/** A bot's trigger request as parsed (trigger-tools.ts). */
type Asked =
  | { kind: "schedule"; proposal: { action: string; routineId?: string } }
  | { kind: "webhook"; operation: { action: string; webhookId?: string } }
  | { kind: "app"; operation: { action: string; triggerId?: string } };

export interface TakeDeps {
  authority: Pick<AutomationAuthority, "item" | "subjectOf" | "mustTake">;
  /** Whether this person sees the automation at least in summary. */
  seen(auth: RequestAuth, id: string): boolean;
  change(kind: Exclude<AutomationKind, "channel" | "messenger-trigger">, id: string, patch: { enabled?: true }, by: Editor): unknown;
  unattended(turn: TakeTurn): boolean;
  ownLineOf(threadId: string, generation: string): string | null;
  askersOf(threadId: string, generation: string): readonly string[];
  privateTo(threadId: string): string | null;
  inRoom(threadId: string): boolean;
  nameOf(key: string): string | null | undefined;
  language(threadId: string): string | undefined;
  personOf(auth: RequestAuth): string | undefined;
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
}

type Result = { status: number; body: Record<string, unknown> };
const failed = (error: unknown): Result => ({ status: (error as { status?: number }).status ?? 400, body: { error: error instanceof Error ? error.message : String(error) } });
const NOT_YOURS_TO_ASK = "Only the person's own request can take an automation over.";
const NOT_PRIVATE = "Ask for this in your own private conversation.";

export function createTake(deps: TakeDeps) {
  // ponytail: kept in memory, so a restart expires the open cards; the person asks again.
  const open = new Map<string, { person: string; id: string; threadId: string }>();

  /** The item and its kind; throws when this person may not take it. */
  function takeable(person: string, id: string) {
    const subject = deps.authority.subjectOf(id), item = deps.authority.item(id);
    // A trigger of a channel is changed on its own screen alone.
    if (!subject || !item || subject.kind === "channel" || subject.kind === "messenger-trigger") throw Object.assign(new Error("no such automation"), { status: 404 });
    if (item.createdBy !== person) deps.authority.mustTake(subject.kind, item, person);
    return { kind: subject.kind, item };
  }

  async function perform(person: string, id: string): Promise<void> {
    const { kind, item } = takeable(person, id);
    if (item.createdBy === person) return;
    // One paused for want of authority runs again in its new author's name; one a person turned off stays off, and so
    // does one a backup brought: whoever takes it reads it before it runs.
    await deps.change(kind, id, item.pausedReason && item.pausedReason !== "awaiting-author" ? { enabled: true } : {}, { person, take: true });
  }

  function close(threadId: string, requestId: string, more: Partial<OptionCardData>): void {
    open.delete(requestId);
    const message = deps.store.messagesFor(threadId).find((one) => one.card?.requestId === requestId);
    if (message?.card) deps.store.patchMessage(threadId, message.id, { card: { ...message.card, ...more } });
  }

  function ask(turn: TakeTurn, id: string): Result {
    const person = turn.actor, askers = deps.askersOf(turn.threadId, turn.generation);
    if (!person || deps.unattended(turn) || deps.ownLineOf(turn.threadId, turn.generation) !== person || askers.length !== 1 || askers[0] !== person) {
      return { status: 403, body: { error: NOT_YOURS_TO_ASK } };
    }
    if (deps.inRoom(turn.threadId) || deps.privateTo(turn.threadId) !== person) return { status: 403, body: { error: NOT_PRIVATE } };
    const { item } = takeable(person, id);
    if (item.createdBy === person) return { status: 200, body: { state: "already" } };
    for (const [requestId, older] of open) {
      if (older.person === person && older.id === id) close(older.threadId, requestId, { expired: true, options: [] });
    }
    const requestId = newId();
    open.set(requestId, { person, id, threadId: turn.threadId });
    const line = (key: ServerLineKey, params: Record<string, string>) => serverLine(deps.language(turn.threadId), key, params);
    const author = item.createdBy && deps.nameOf(item.createdBy);
    deps.store.appendMessage(turn.threadId, {
      role: "bot", kind: "options",
      card: {
        requestId, tool: "trigger", options: ["Confirm", "Cancel"], fixedOptions: true, takeRequest: { automation: id },
        title: line("server.automations.take.title", { name: item.name }),
        subtitle: author ? line("server.automations.take.from", { author }) : line("server.automations.take.unsigned", {}),
      },
    });
    return { status: 201, body: { state: "asks" } };
  }

  return {
    /** Null when the request is not to take one over. */
    fromTool(request: Asked, turn: TakeTurn): Result | null {
      const [action, id] = request.kind === "schedule" ? [request.proposal.action, request.proposal.routineId]
        : request.kind === "webhook" ? [request.operation.action, request.operation.webhookId] : [request.operation.action, request.operation.triggerId];
      if (action !== "take") return null;
      try { return ask(turn, id ?? ""); } catch (error) { return failed(error); }
    },

    /** From the screen, by the person themselves. */
    async now(auth: RequestAuth, kind: AutomationKind, id: string): Promise<Result> {
      const person = deps.personOf(auth);
      if (!person) return { status: 403, body: { error: "Sign in to take an automation over." } };
      if (deps.authority.subjectOf(id)?.kind !== kind || !deps.seen(auth, id)) return { status: 404, body: { error: "no such automation" } };
      try { await perform(person, id); } catch (error) { return failed(error); }
      return { status: 200, body: { ok: true } };
    },

    /** Null when no card of this kind has this id. */
    answer({ threadId, requestId, behavior, auth }: { threadId: string; requestId: string; behavior: string; auth: RequestAuth }): Promise<Result> | null {
      const card = deps.store.messagesFor(threadId).find((one) => one.card?.requestId === requestId)?.card;
      if (!card?.takeRequest) return null;
      return (async () => {
        if (behavior !== "allow" && behavior !== "deny") return { status: 400, body: { error: "Answer with Confirm or Cancel." } };
        const settled = (outcome: "allowed-once" | "rejected", alreadySettled = false): Result => ({ status: 200, body: { ok: true, outcome, alreadySettled } });
        if (card.answered || card.dismissed || card.expired) return settled(card.answered === "allow" ? "allowed-once" : "rejected", true);
        const asked = open.get(requestId);
        if (!asked || asked.threadId !== threadId) {
          close(threadId, requestId, { expired: true, options: [] });
          return settled("rejected");
        }
        if (deps.personOf(auth) !== asked.person) return { status: 403, body: { error: "Only the person who asked for this can answer this card." } };
        if (behavior === "deny") {
          close(threadId, requestId, { answered: "deny" });
          return settled("rejected");
        }
        open.delete(requestId);
        try {
          if (!deps.seen(auth, asked.id)) throw new Error("gone");
          await perform(asked.person, asked.id);
        } catch {
          close(threadId, requestId, { expired: true, options: [] });
          return settled("rejected");
        }
        close(threadId, requestId, { answered: "allow" });
        return settled("allowed-once");
      })();
    },
  };
}
