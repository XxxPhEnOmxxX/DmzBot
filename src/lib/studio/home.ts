// Where the app opens (2026-12-27-86): on the map, or on a conversation beside it.
import { canChat } from "@/lib/can-chat";
import { hiddenFromSidebar } from "@/lib/default-bot";
import type { Bot } from "@/state/store";
import { currentTeamPeople, personId } from "@/state/team-people";
import { isPlaceId } from "../../../shared/place-ids";
import type { Home } from "./place";


type HomeBot = Pick<Bot, "id" | "hidden" | "yourAccess" | "settingsOnly" | "defaultBot" | "sidebarHidden">;

/** `viewer`: how bots name the person, undefined while it is not known. `saved`: what this tab had; its `botId` may be a
 * room's. */
export function homeFor(bots: readonly HomeBot[], viewer: string | null | undefined, saved: Home | null): Home {
  if (saved) return saved;
  const listed = (bot: HomeBot) => viewer === undefined ? !(bot.defaultBot && bot.sidebarHidden) : !hiddenFromSidebar(bot, viewer);
  const [only, another] = bots.filter((bot) => !bot.hidden && !isPlaceId(bot.id) && canChat(bot) && listed(bot));
  return only && !another ? { view: "chat", botId: only.id } : { view: "studio" };
}

/** Where the first snapshot opens, and the conversation it opens with. */
export function openingOn(bots: readonly HomeBot[], saved: Home | null, resumeId: string | undefined): { home: Home; resumeId: string | undefined } {
  const me = currentTeamPeople()?.me, home = homeFor(bots, me ? personId(me) : undefined, saved);
  return { home, resumeId: home.view === "chat" ? home.botId : resumeId };
}

/** What the first snapshot puts on the screen: the conversation of `home` only if that is the one it opened. */
export function landing(home: Home | undefined, selectedId: string): { activeView?: "studio" | "chat" } {
  if (!home) return {};
  return { activeView: home.view === "chat" && home.botId === selectedId ? "chat" : "studio" };
}
