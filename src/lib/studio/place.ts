// What a tab has on the screen, the map or a conversation, for when it is loaded again (2026-12-27-86). Only ids are kept,
// and only for the life of the tab. Read before the app's own modules are in, so it brings none of them.
import { readLastConversation } from "@/lib/last-conversation";
import type { AppState } from "@/state/store";

export type Home = { view: "studio" } | { view: "chat"; botId: string };

const KEY = "dmz-studio-place";
const STUDIO: Home = { view: "studio" };

/** The map or the conversation, whichever a page covers or is on the screen now. */
export function placeBehind({ activeView, behind }: Pick<AppState, "activeView" | "behind">): "studio" | "chat" {
  return activeView === "studio" || activeView === "chat" ? activeView : behind ?? "chat";
}

export function readPlace(): Home | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { view?: unknown; botId?: unknown } | null;
    if (kept?.view === "studio") return STUDIO;
    return kept?.view === "chat" && typeof kept.botId === "string" && kept.botId ? { view: "chat", botId: kept.botId } : null;
  } catch { return null; }
}

export function rememberPlace(state: Pick<AppState, "activeView" | "behind" | "selectedId">): void {
  const place: Home = placeBehind(state) === "chat" && state.selectedId ? { view: "chat", botId: state.selectedId } : STUDIO;
  try { sessionStorage.setItem(KEY, JSON.stringify(place)); } catch {}
}

/** What shows before the first snapshot. */
export const openingView = (): "studio" | "chat" => readPlace()?.view ?? "studio";

/** The conversation the first snapshot brings whole: this tab's, else the last one opened in this browser. */
export function openingConversation(): string | undefined {
  const place = readPlace();
  return (place?.view === "chat" ? place.botId : readLastConversation()) ?? undefined;
}
