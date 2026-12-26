// A mandate given by talking to the agent (ADR 0021, 3.5 and 3.10; 2026-12-14-28). Narrowing applies at once. Widening
// takes the responsible's own turn, in their private conversation, with nothing from outside in it, and then their own
// yes on a card, at any approval level: it is this server's card, not an engine's request.
// Security invariants: a turn nobody watches never widens; only who asked answers the card, once, over the mandate as it
// was; permissions are checked again at the answer; without `readOutside` nothing widens.
import { isDeepStrictEqual } from "node:util";

import type { Mandate, TurnRef } from "../../shared/mandate.ts";
import type { OptionCardData } from "../../shared/wire.ts";
import { newId } from "../contracts.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { Store } from "../store.ts";
import type { AutomationItem } from "./automation-authority.ts";
import { type MandateHost, narrows } from "./mandate.ts";

export interface MandateTurn extends TurnRef {
  /** Whoever this turn acts for (server/host/turn-actor.ts). */
  actor?: string;
  unattended: boolean;
}

export interface MandateToolDeps {
  mandates: Pick<MandateHost, "get" | "check" | "give">;
  item(id: string): AutomationItem | undefined;
  ownLineOf(threadId: string, generation: string): string | null;
  askersOf(threadId: string, generation: string): readonly string[];
  privateTo(threadId: string): string | null;
  inRoom(threadId: string): boolean;
  /** Whether the turn read content from outside (server/turn-taint.ts, 2026-12-13-13). Absent: nothing widens. */
  readOutside?: (threadId: string) => boolean;
  language(threadId: string): string | undefined;
  personOf(auth: RequestAuth): string | undefined;
  nameOf?(botId: string): string | undefined;
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
}
import { dataCleanupOn } from "../data/cleanup.ts";

const NOTHING: Mandate = { classes: [], native: "refused", outside: "refuse" };
const CLASS_LINES = {
  "send-pay": "server.automations.mandate.send", write: "server.automations.mandate.write",
  delete: "server.automations.mandate.delete", "grant-access": "server.automations.mandate.grant",
} as const satisfies Record<string, ServerLineKey>;
const refused = (message: string): Error => Object.assign(new Error(message), { status: 403 });

interface Asked { person: string; automation: string; mandate: Mandate; had: Mandate; threadId: string }

export function createMandateTool(deps: MandateToolDeps) {
  // ponytail: kept in memory, so a restart expires the open cards; the person asks again.
  const open = new Map<string, Asked>();

  function words(threadId: string, name: string, mandate: Mandate, had: Mandate): { title: string; subtitle: string } {
    const line = (key: ServerLineKey, params?: Record<string, string | number>) => serverLine(deps.language(threadId), key, params);
    const listed = (one: Mandate) => [...one.classes.map((cls) => line(CLASS_LINES[cls])), ...(one.native === "free" ? [line("server.automations.mandate.native")] : [])];
    const may = listed(mandate), before = listed(had), added = may.filter((one) => !before.includes(one));
    const adds = before.length && added.length ? `. ${line("server.automations.mandate.adds", { what: added.join(", ") })}` : "";
    const wait = mandate.outside === "wait" ? `. ${line("server.automations.mandate.wait", { hours: Math.ceil((mandate.waitMinutes ?? 24 * 60) / 60) })}` : "";
    const what = may.join(", ") || line("server.automations.mandate.nothing");
    const tables = mandate.classes.includes("delete") && dataCleanupOn() ? ` ${line("server.automations.mandate.deleteTables")}` : "";
    // Quoted, so that a path written to read like the rest of the sentence stays a path.
    const pages = (mandate.publicPages ?? []).map(({ source, days }) => `${JSON.stringify(source)} (${days === null ? line("server.automations.mandate.pageNoDate") : line("server.automations.mandate.pageDays", { days })})`);
    const publics = pages.length ? `. ${line("server.automations.mandate.pages", { pages: pages.join(", ") })}` : "";
    const names = (mandate.mayAsk ?? []).map((one) => deps.nameOf?.(one.id) ?? one.id);
    const asks = names.length ? `. ${line("server.automations.mandate.mayAsk", { names: names.join(", ") })}` : "";
    return { title: line("server.automations.mandate.title", { name }), subtitle: `${line("server.automations.mandate.allows", { name, what })}${adds}${wait}${asks}${publics}${tables && `.${tables}`}` };
  }

  /** The card of `requestId` can no longer be answered. */
  function close(threadId: string, requestId: string, more: Partial<OptionCardData>): void {
    open.delete(requestId);
    const message = deps.store.messagesFor(threadId).find((one) => one.card?.requestId === requestId);
    if (message?.card) deps.store.patchMessage(threadId, message.id, { card: { ...message.card, ...more } });
  }

  /** Why this turn may not widen; null when it may. */
  function closed(turn: MandateTurn, person: string): string | null {
    const askers = deps.askersOf(turn.threadId, turn.generation);
    if (turn.unattended || deps.ownLineOf(turn.threadId, turn.generation) !== person || askers.length !== 1 || askers[0] !== person) {
      return "Only the responsible person's own request can let this do more on its own.";
    }
    if (deps.inRoom(turn.threadId) || deps.privateTo(turn.threadId) !== person) return "Ask for this in your own private conversation.";
    if (!deps.readOutside || deps.readOutside(turn.threadId)) return "This turn may have read content from outside, so it can't let this do more on its own. Ask again in a new message, or use Automations.";
    return null;
  }

  return {
    /** What a bot asked for. Throws a 403 with the reason. */
    request(turn: MandateTurn, automation: string, mandate: Mandate): { is: "applied" | "asks" } {
      const item = deps.item(automation), person = turn.actor;
      if (!item || !person || item.createdBy !== person) throw refused("Only the person responsible for this automation gives its mandate.");
      const had = deps.mandates.get(automation) ?? NOTHING;
      if (narrows(mandate, had)) {
        deps.mandates.give(automation, mandate, { person, unattended: true });
        return { is: "applied" };
      }
      const why = closed(turn, person);
      if (why) throw refused(why);
      deps.mandates.check(automation, mandate, { person, unattended: false });
      for (const [requestId, older] of open) {
        if (older.automation === automation) close(older.threadId, requestId, { expired: true, options: [] });
      }
      const requestId = newId();
      open.set(requestId, { person, automation, mandate, had, threadId: turn.threadId });
      deps.store.appendMessage(turn.threadId, {
        role: "bot", kind: "options",
        card: { requestId, tool: "trigger", ...words(turn.threadId, item.name ?? automation, mandate, had), options: ["Confirm", "Cancel"], fixedOptions: true, mandateRequest: { automation } },
      });
      return { is: "asks" };
    },

    /** Null when no mandate card has this id. */
    answer({ threadId, requestId, behavior, auth }: { threadId: string; requestId: string; behavior: string; auth: RequestAuth }): { status: number; body: Record<string, unknown> } | null {
      const card = deps.store.messagesFor(threadId).find((one) => one.card?.requestId === requestId)?.card;
      if (!card?.mandateRequest) return null;
      if (behavior !== "allow" && behavior !== "deny") return { status: 400, body: { error: "Answer with Confirm or Cancel." } };
      const settled = (outcome: "allowed-once" | "rejected", alreadySettled = false) => ({ status: 200, body: { ok: true, outcome, alreadySettled } });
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
      try {
        if (!isDeepStrictEqual(deps.mandates.get(asked.automation) ?? NOTHING, asked.had)) throw new Error("changed");
        deps.mandates.give(asked.automation, asked.mandate, { person: asked.person, unattended: false });
      } catch {
        close(threadId, requestId, { expired: true, options: [] });
        return settled("rejected");
      }
      close(threadId, requestId, { answered: "allow" });
      return settled("allowed-once");
    },
  };
}

export type MandateTool = ReturnType<typeof createMandateTool>;
