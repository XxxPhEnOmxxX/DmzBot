import { useSyncExternalStore } from "react";
import type { Action } from "@/state/store";

/** A group to open on Settings → Groups, at one of its blocks. Every request is a new object, so asking again lands there again. */
export interface GroupRequest { unit: string; block: "group-bots" | "group-people" | "group-coordinator" }

let latest: GroupRequest | null = null;
const watchers = new Set<() => void>();
const publish = (next: GroupRequest | null) => { latest = next; for (const watch of watchers) watch(); };
const subscribe = (watch: () => void) => { watchers.add(watch); return () => { watchers.delete(watch); }; };

/** The action that opens Settings at that block of the group. */
export function openGroup(unit: string, block: GroupRequest["block"]) {
  publish({ unit, block });
  return { type: "toggleAppSettings", open: true, section: "groups" } as const satisfies Action;
}
export const finishGroupRequest = (request: GroupRequest) => { if (latest === request) publish(null); };
export const useGroupRequest = () => useSyncExternalStore(subscribe, () => latest, () => latest);
