import { useEffect, useState } from "react";
import type { RailPlace, RailState } from "../../electron/cloud-rail.mjs";
import { t } from "@/lib/i18n";

const NONE: RailState = { places: [], add: { cloud: false, link: false, address: false } };
let current: RailState = NONE;
let started = false;
const listeners = new Set<(state: RailState) => void>();

function bridge() {
  const workspaces = typeof window === "undefined" || window.ogb?.remoteClient?.active ? undefined : window.ogb?.workspaces;
  return workspaces?.places ? workspaces : undefined;
}

/** Main's list again (it changed, or the window came back): every rail and switcher on the page sees the same one. */
export function refreshPlaces(): Promise<void> {
  const workspaces = bridge();
  if (!workspaces?.places) return Promise.resolve();
  return workspaces.places().then((next) => {
    current = next && Array.isArray(next.places) ? next : NONE;
    for (const listener of listeners) listener(current);
  }, () => {});
}

function start() {
  if (started) return;
  started = true;
  bridge()?.onChanged?.(() => void refreshPlaces());
  window.addEventListener("focus", () => void refreshPlaces());
  void refreshPlaces();
}

/** The rail's places as main lists them for this page: none in a browser, on an older app, or on a server's own page. */
export function usePlaces(): RailState {
  const [state, setState] = useState<RailState>(current);
  useEffect(() => {
    if (!bridge()) return;
    listeners.add(setState);
    start();
    setState(current);
    return () => { listeners.delete(setState); };
  }, []);
  return state;
}

/** Whether a rail of places stands beside this page: the window's own (main says so: `beside`), or one drawn on it from a
 * list main gave it. */
export const railShown = (state: RailState): boolean => state.beside === true || state.places.length > 0;

/** This computer's circle: This computer, or a workspace of its own (a profile) under its own name. */
export function computerName(place: Pick<RailPlace, "profile"> & Partial<Pick<RailPlace, "named" | "name">>): string {
  return place.profile && place.named && place.name ? place.name : t("rail.thisComputer");
}

export type WorkspaceState = Awaited<ReturnType<NonNullable<NonNullable<typeof window.ogb>["workspaces"]>["state"]>>;

const CLOUD_HOME_NAME = "My Cloud";

/** The name of the place a window shows: its team, the Cloud's own name, the workspace or This computer. */
export function windowPlaceName(place: WorkspaceState, team: string | undefined): string {
  if (place.home) return team || (place.name && place.name !== CLOUD_HOME_NAME ? place.name : t("cloudSetup.myCloud"));
  if (place.profile) return place.profileName || computerName({ profile: place.profile });
  if (place.local && !place.localPath) return t("rail.thisComputer");
  return place.name;
}

/** A circle's letters: the first of up to two words, so "Client A" is CA and "Acme" is A. */
export function placeInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = (word: string | undefined) => (word ? Array.from(word)[0] ?? "" : "");
  return (first(words[0]) + (words.length > 1 ? first(words[1]) : "")).toLocaleUpperCase();
}

export type { RailPlace, RailState };
