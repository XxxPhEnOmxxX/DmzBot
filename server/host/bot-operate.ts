// Server mode: who operates a bot's browser is who may chat with it or edit it (decisions.md#controle-do-navegador), one
// rule for both live views and for the network of a person driving one. The level is read at each use, never kept.
import { atLeast } from "../../shared/bot-access.ts";
import type { Viewer, VisibleSet } from "../bot-visibility.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { RequestAuth } from "../request-auth.ts";

export interface BotOperateDeps {
  /** The people of server mode; null in local mode. */
  people: Pick<PeopleDirectory, "byKey" | "permissionsOf"> | null;
  viewerFor(auth: RequestAuth): Viewer;
  visibleTo(viewer: Viewer): VisibleSet;
}

export function createBotOperate(deps: BotOperateDeps) {
  const operates = (viewer: Viewer, botId: string) => atLeast(deps.visibleTo(viewer).level(botId), "chat");
  return {
    /** Whether this request's sender operates the bot now. */
    byAuth: (auth: RequestAuth, botId: string): boolean => operates(deps.viewerFor(auth), botId),
    /** The same of a person known by their key alone, as the browser's gate knows who took control. */
    byPerson(person: string, botId: string): boolean {
      const who = deps.people?.byKey(person);
      if (who?.state !== "active") return false;
      const manages = deps.people!.permissionsOf(person)?.has("bots.manage") === true;
      return operates({ kind: "member", email: who.email, person, ...(manages ? { manages: true as const } : {}) }, botId);
    },
  };
}
