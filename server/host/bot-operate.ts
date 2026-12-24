// Server mode: who operates a bot's browser is who may chat with it or edit it (decisions.md#controle-do-navegador) and
// reads its conversations, which managing bots alone does not give (2026-12-14-30), one
// rule for both live views and for the network of a person driving one. The level is read at each use, never kept.
import { atLeast } from "../../shared/bot-access.ts";
import type { Viewer, VisibleSet } from "../bot-visibility.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { RequestAuth } from "../request-auth.ts";

export interface BotOperateDeps {
  /** The people of the server. */
  people: Pick<PeopleDirectory, "byKey" | "permissionsOf">;
  viewerFor(auth: RequestAuth): Viewer;
  visibleTo(viewer: Viewer): VisibleSet;
}

export function createBotOperate(deps: BotOperateDeps) {
  const operates = (viewer: Viewer, botId: string) => {
    const visible = deps.visibleTo(viewer);
    return atLeast(visible.level(botId), "chat") && visible.reads(botId);
  };
  const viewerOf = (person: string): Viewer | null => {
    const who = deps.people.byKey(person);
    if (who?.state !== "active") return null;
    const manages = deps.people.permissionsOf(person)?.has("bots.manage") === true;
    return { kind: "member", email: who.email, person, ...(manages ? { manages: true as const } : {}) };
  };
  return {
    /** Whether this request's sender operates the bot now. */
    byAuth: (auth: RequestAuth, botId: string): boolean => operates(deps.viewerFor(auth), botId),
    /** The same of a person known by their key alone, as the browser's gate knows who took control. */
    byPerson(person: string, botId: string): boolean {
      const viewer = viewerOf(person);
      return viewer !== null && operates(viewer, botId);
    },
    /** Whether that person sees the bot, its settings included, operating it or not. */
    seesByPerson(person: string, botId: string): boolean {
      const viewer = viewerOf(person);
      return viewer !== null && deps.visibleTo(viewer).bot(botId);
    },
  };
}
