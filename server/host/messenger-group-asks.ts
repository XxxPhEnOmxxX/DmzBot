// The yes to what someone asked for in a messenger's group, given in their own conversation with the bot and never in the
// group (spec 2026-12-27-96, section 5). Security invariants: it is of who asked and nobody else, for the values on the card,
// once, for nine minutes; what deletes or gives access is answered on the web alone; a card of another run runs nothing.
import { randomUUID } from "node:crypto";

import type { OptionCardData } from "../../shared/wire.ts";
import { redactSecretsInText } from "../redact.ts";
import type { RequestAuth } from "../request-auth.ts";
import { narrowedHere } from "../request-context.ts";
import { serverLine } from "../server-lines.ts";
import type { Store } from "../store.ts";
import { userError } from "../user-errors.ts";
import type { GroupAsk, GroupTurn } from "./messenger-group-call.ts";

const WAIT_MS = 9 * 60_000, SHOWN_MAX = 4_000;
type Result = NonNullable<NonNullable<OptionCardData["groupRequest"]>["result"]>;
/** "over": answered, late, or of another run. */
export type GroupAnswered = "allowed" | "denied" | "over" | "not-theirs" | "only-web";

export interface GroupAsksDeps {
  store: Pick<Store, "appendMessage" | "messagesFor" | "patchMessage">;
  personOf(auth: RequestAuth): { key: string; id: string } | null;
  /** Where this person talks with the bot alone; null when there is nowhere. */
  direct(person: string, botId: string): string | null;
  language(person: string): string | undefined;
  /** In which group it was asked, in the words of this person's language. */
  whereOf?(group: string, person: string): string;
  posted?(person: string, group: string): void;
}

export function createGroupAsks({ store, personOf, direct, language, whereOf, posted }: GroupAsksDeps) {
  const open = new Map<string, { person: string; bot: string; group: string; threadId: string; web: boolean; end(result: Result): void }>();
  const lineOf = (threadId: string, request: string) => store.messagesFor(threadId).find(({ card }) => card?.requestId === request && card.groupRequest);
  function patch(threadId: string, request: string, change: Partial<OptionCardData>): void {
    const line = lineOf(threadId, request);
    if (line?.card) store.patchMessage(threadId, line.id, { card: { ...line.card, ...change } });
  }

  /** Null when the card is not one of these. */
  function resolve(person: string | null, threadId: string, request: string, allow: boolean, from: "web" | "messenger"): GroupAnswered | null {
    const line = lineOf(threadId, request), waits = open.get(request);
    if (!line?.card) return null;
    if (!waits || waits.threadId !== threadId) {
      if (!line.card.answered && !line.card.expired) patch(threadId, request, { answered: "unavailable", dismissed: true });
      return "over";
    }
    if (person !== waits.person) return "not-theirs";
    if (waits.web && from !== "web") return "only-web";
    waits.end(allow ? "allowed" : "denied");
    return allow ? "allowed" : "denied";
  }

  return {
    resolve,
    async ask({ botId, threadId: group }: GroupTurn, { person, label, tool, cls, args }: GroupAsk): Promise<boolean> {
      const threadId = direct(person, botId), subtitle = redactSecretsInText(`${whereOf ? `${whereOf(group, person)}\n` : ""}${label}: ${tool}\n${JSON.stringify(args, null, 2)}`);
      // Nobody says yes to what they were not shown.
      if (threadId === null || subtitle.length > SHOWN_MAX) return false;
      const request = randomUUID(), web = cls === "delete" || cls === "grant-access", groupRequest = { tool, ...(web ? { web: true as const } : {}) };
      const title = serverLine(language(person), cls === "send-pay" ? "server.outsideContent.send.title" : "server.outsideContent.change.title");
      return new Promise<boolean>((resolve) => {
        const clock = setTimeout(() => { end("expired"); }, WAIT_MS);
        clock.unref?.();
        function end(result: Result): void {
          clearTimeout(clock);
          if (!open.delete(request)) return;
          try {
            patch(threadId!, request, { groupRequest: { ...groupRequest, result }, ...(result === "expired" ? { expired: true, options: [] } : { answered: result === "allowed" ? "allow" : "deny" }) });
          } finally { resolve(result === "allowed"); }
        }
        open.set(request, { person, bot: botId, group, threadId, web, end });
        store.appendMessage(threadId, { role: "bot", kind: "options", card: { title, subtitle, options: ["Allow", "Deny"], requestType: "permission", requestId: request, tool, groupRequest } });
        posted?.(person, group);
      });
    },

    /** As the other cards a person answers (routes/bot-messages.ts), from the web or from a messenger. */
    answer({ threadId, requestId, behavior, auth }: { threadId: string; requestId: string; behavior: string; auth: RequestAuth }): { status: number; body: Record<string, unknown> } | null {
      if (!lineOf(threadId, requestId)) return null;
      if (behavior !== "allow" && behavior !== "deny") return { status: 400, body: { error: "Allow it or deny it." } };
      const who = personOf(auth), done = resolve(who?.id ?? null, threadId, requestId, behavior === "allow", who && narrowedHere(who.key) ? "messenger" : "web");
      if (done === "not-theirs" || done === "only-web") return { status: 403, body: userError("serverError.messengers.groupAskRefused") };
      return { status: 200, body: { ok: true, outcome: done === "allowed" ? "allowed-once" : done === "denied" ? "rejected" : "unavailable" } };
    },

    /** Who asked, in which line and of which bot, while it waits. */
    whose(threadId: string, request: string): { person: string; group: string; bot: string } | null {
      const waits = open.get(request);
      return waits?.threadId === threadId ? { person: waits.person, group: waits.group, bot: waits.bot } : null;
    },

    /** What waits for a yes that may be given no more: it was not done. */
    letGo(which: (one: { person: string; group: string }) => boolean): void { for (const one of [...open.values()]) if (which(one)) one.end("expired"); },

    /** The server stops: what waited was not done. */
    close(): void { for (const { end } of open.values()) end("expired"); },
  };
}
export type GroupAsks = ReturnType<typeof createGroupAsks>;
