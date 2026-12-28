// The yes to what someone asked for in a messenger's group, given in their own conversation with the bot and never in the
// group (spec 2026-12-27-96, section 5). Security invariants: it is of who asked and nobody else, for the values on the card,
// once, for nine minutes; what deletes or gives access is answered on the web alone; a card of another run runs nothing.
import { randomUUID } from "node:crypto";

import type { OptionCardData } from "../../shared/wire.ts";
import { redactSecretsInText } from "../redact.ts";
import { serverLine } from "../server-lines.ts";
import type { Store } from "../store.ts";
import type { GroupAsk, GroupTurn } from "./messenger-group-call.ts";

const WAIT_MS = 9 * 60_000, SHOWN_MAX = 4_000;
type Result = NonNullable<NonNullable<OptionCardData["groupRequest"]>["result"]>;
/** "over": answered, late, or of another run. */
export type GroupAnswered = "allowed" | "denied" | "over" | "not-theirs" | "only-web";

export interface GroupAsksDeps {
  store: Pick<Store, "appendMessage" | "messagesFor" | "patchMessage">;
  /** Where this person talks with the bot alone; null when there is nowhere. */
  direct(person: string, botId: string): string | null;
  language(person: string): string | undefined;
  posted?(threadId: string, title: string): void;
}

export function createGroupAsks({ store, direct, language, posted }: GroupAsksDeps) {
  const open = new Map<string, { person: string; threadId: string; web: boolean; end(result: Result): void }>();
  const lineOf = (threadId: string, request: string) => store.messagesFor(threadId).find(({ card }) => card?.requestId === request && card.groupRequest);
  function patch(threadId: string, request: string, change: Partial<OptionCardData>): void {
    const line = lineOf(threadId, request);
    if (line?.card) store.patchMessage(threadId, line.id, { card: { ...line.card, ...change } });
  }

  return {
    async ask({ botId }: GroupTurn, { person, label, tool, cls, args }: GroupAsk): Promise<boolean> {
      const threadId = direct(person, botId), subtitle = redactSecretsInText(`${label}: ${tool}\n${JSON.stringify(args, null, 2)}`);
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
        open.set(request, { person, threadId, web, end });
        store.appendMessage(threadId, { role: "bot", kind: "options", card: { title, subtitle, options: ["Allow", "Deny"], requestType: "permission", requestId: request, tool, groupRequest } });
        posted?.(threadId, title);
      });
    },

    /** Null when the card is not one of these. */
    resolve(person: string | null, threadId: string, request: string, allow: boolean, from: "web" | "messenger"): GroupAnswered | null {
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
    },

    /** The server stops: what waited was not done. */
    close(): void { for (const { end } of open.values()) end("expired"); },
  };
}
export type GroupAsks = ReturnType<typeof createGroupAsks>;
