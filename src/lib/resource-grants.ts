// Who may use each resource of the company (ADR 0025), as the server says, shared by every screen that shows it.
// Only who manages connections can read or change it.
import { useEffect, useSyncExternalStore } from "react";

import { appResource, type ResourceKey } from "../../shared/resource-grants";
import { api } from "@/state/store";

export interface ReleaseState {
  all: boolean;
  bots: string[];
}
export type ReleaseChoice = { scope: "all" } | { scope: "none" } | { scope: "bots"; bots: string[] };
export type Grants = Record<string, ReleaseState>;

/** The server keys an app by its canonical slug ("x" is Composio's "twitter"). */
export const appResourceOf = (slug: string): ResourceKey => {
  const normalized = slug.trim().toLowerCase();
  return appResource(normalized === "x" ? "twitter" : normalized);
};

/** Nothing read is nothing released. */
export const releasedTo = (grants: Grants | null, resource: ResourceKey, botId: string): boolean => {
  const state = grants?.[resource];
  return Boolean(state && (state.all || state.bots.includes(botId)));
};

let cached: { grants: Grants | null; error: boolean } = { grants: null, error: false };
let inflight: Promise<void> | null = null;
let generation = 0;
const listeners = new Set<() => void>();
export const snapshotGrants = () => cached;
const set = (next: typeof cached) => {
  cached = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function loadGrants(): Promise<void> {
  if (inflight) return inflight;
  const request = ++generation;
  inflight = api("/api/resource-grants")
    .then((result) => {
      if (request === generation) set({ grants: (result as { grants?: Grants }).grants ?? {}, error: false });
    })
    .catch(() => {
      if (request === generation) set({ ...cached, error: true });
    })
    .finally(() => {
      if (request === generation) inflight = null;
    });
  return inflight;
}

export async function saveRelease(resource: ResourceKey, choice: ReleaseChoice): Promise<{ takesEffect?: "now" | "next-turn" }> {
  const at = resource.indexOf(":");
  const answer = await api(`/api/resource-grants/${resource.slice(0, at)}/${encodeURIComponent(resource.slice(at + 1))}`, {
    method: "PUT", body: JSON.stringify(choice),
  }) as ReleaseState & { takesEffect?: "now" | "next-turn" };
  // A read that started before this save would bring the old answer back.
  generation += 1;
  inflight = null;
  set({ grants: { ...cached.grants, [resource]: { all: Boolean(answer.all), bots: answer.bots ?? [] } }, error: false });
  return answer.takesEffect ? { takesEffect: answer.takesEffect } : {};
}

/** `enabled` false reads nothing: the server refuses who does not manage connections. */
export function useResourceGrants(enabled = true): { grants: Grants | null; error: boolean; refresh(): Promise<void> } {
  const current = useSyncExternalStore(subscribe, snapshotGrants, snapshotGrants);
  useEffect(() => {
    if (enabled) void loadGrants();
  }, [enabled]);
  return { ...current, refresh: loadGrants };
}

/** For tests: forgets what was read. */
export function resetGrants(): void {
  generation += 1;
  inflight = null;
  set({ grants: null, error: false });
}
