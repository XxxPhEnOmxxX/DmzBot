// This computer and My Cloud together (electron/places-together.mjs), as a page sees it: the other place's bots, listed
// beside its own. Every row carries its `home`, and ids are unique only within a place, so rows are keyed by home and id.
import { useEffect, useSyncExternalStore } from "react";
import type { CommandsBetween, PlacesTogetherState } from "../../electron/places-together.mjs";

export type { CommandsBetween, PlacesTogetherState };

const bridge = () => (typeof window === "undefined" || window.ogb?.remoteClient?.active ? undefined : window.ogb?.placesTogether);

let known: PlacesTogetherState | null = null;
let watching = 0, unsubscribe: (() => void) | null = null;
const listeners = new Set<() => void>();
/** Each own server's name as main last gave it, kept while a bot of it may still be open here after main stops listing it. */
const serverNames = new Map<string, string>();
const publish = (next: PlacesTogetherState | null) => {
  known = next ?? null;
  for (const place of next?.places ?? []) if (place.name && /^s[0-9a-f]{8}$/.test(place.key)) serverNames.set(place.key, place.name);
  for (const listener of listeners) listener();
};
const read = () => { void bridge()?.state().then(publish, () => publish(null)); };

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Main is asked while any component that draws its answer is on screen, and told again on focus. */
function useWatchTogether(): void {
  useEffect(() => {
    const page = bridge();
    if (!page) return;
    if (watching++ === 0) {
      unsubscribe = page.onChanged(read);
      window.addEventListener("focus", read);
      read();
    }
    return () => {
      if (--watching > 0) return;
      unsubscribe?.();
      unsubscribe = null;
      window.removeEventListener("focus", read);
    };
  }, []);
}

/** What main says about the two places: null in a browser, on another place's page, and until main first answers. */
export function usePlacesTogether(): PlacesTogetherState | null {
  useWatchTogether();
  return useSyncExternalStore(subscribe, () => known, () => null);
}

/** Turns the switch, and says what main kept. From the notice of the default, turning it on never lends commands. */
export async function setPlacesTogether(on: boolean, from?: "notice"): Promise<void> {
  const page = bridge();
  if (page) publish(await (from ? page.set(on, from) : page.set(on)));
}

/** The person closed the notice or used one of its switches: it never shows again. */
export function togetherNoticeDone(): void {
  void bridge()?.noticeDone?.().catch(() => {});
}

/** The notice's own switch for "Let My Cloud's bots run commands on this computer": what main says it is now. */
export async function setTogetherCommands(on: boolean): Promise<boolean> {
  const page = bridge();
  if (!page?.setCommands) throw new Error("unavailable");
  const now = await page.setCommands(on);
  read();
  return now;
}

const ownServer = (place: string | undefined): place is string => Boolean(place) && place !== "cloud" && place !== "computer";

/** Opens one of the other place's bots there. `place`: the key of the server it lives on, when it is one. */
export function openOtherPlaceBot(id: string, place?: string): void {
  const page = bridge();
  void (ownServer(place) ? page?.open(id, place) : page?.open(id))?.catch(() => {});
}

/** The name the person gave the server of their own a placed id (`s<8 hex>:<id>`) or a place's key belongs to, as main
 * last listed it; null for My Cloud, which every page words itself, and for a place main does not list. */
export function ownServerName(idOrKey: string | null | undefined): string | null {
  const key = /^(s[0-9a-f]{8})(?::|$)/.exec(idOrKey ?? "")?.[1];
  return (key && serverNames.get(key)) || null;
}

export function resetPlacesTogetherForTest(): void {
  known = null;
  serverNames.clear();
  watching = 0;
  unsubscribe = null;
  listeners.clear();
}
