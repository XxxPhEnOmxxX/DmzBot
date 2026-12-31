import { placeBehind } from "@/lib/studio/place";
import type { AppState } from "@/state/store";

/** What is on a phone's screen that the back button can step back from, nearest first. */
export interface PhoneBackPlace {
  /** The automations calendar, which covers the list and the menu button. */
  calendar: boolean;
  drawerOpen: boolean;
  panelOpen: boolean;
  /** A file or app preview covers the chat; it has its own store, apart from the side panels, and closes with them. */
  preview: boolean;
  /** The apps page is open; it stays open under the list unless back closes it. */
  appsPage: boolean;
  /** Steps the bot list keeps: the open list, and a screen reached from it. */
  drawerSteps: number;
  /** Screens between what is on and the one back leaves the app from (stepsHome). */
  home: number;
  /** Levels open inside the screen (phone-layers). */
  layers?: number;
}

export type PhoneBackStep = "calendar" | "drawer" | "panels" | "layer" | "apps-page" | "home";

/** How far the Studio is: a page goes back to what it covers, and a conversation to the Studio. `opensOnChat`: the
 * conversation is the first screen itself. */
export function stepsHome(state: Pick<AppState, "activeView" | "behind">, opensOnChat = false): number {
  const page = state.activeView !== "studio" && state.activeView !== "chat";
  return (page ? 1 : 0) + (placeBehind(state) === "chat" && !opensOnChat ? 1 : 0);
}

export function phoneBackSteps(place: PhoneBackPlace): number {
  return (place.calendar ? 1 : 0) + (place.panelOpen || place.preview ? 1 : 0) + place.drawerSteps + place.home + (place.layers ?? 0);
}

/**
 * One back press: the calendar goes back to the automations list, then the open list closes, then the side panels;
 * the apps page reached from the list closes as the list comes back. After the list, the way to the Studio.
 */
export function phoneBackStep(place: PhoneBackPlace): PhoneBackStep {
  if (place.calendar) return "calendar";
  if (place.drawerOpen) return place.drawerSteps > 0 || place.home === 0 ? "drawer" : "home";
  if (place.panelOpen || place.preview) return "panels";
  if (place.layers) return "layer";
  if (place.appsPage && (place.drawerSteps > 0 || place.home > 0)) return "apps-page";
  return place.drawerSteps > 0 || place.home === 0 ? "drawer" : "home";
}
