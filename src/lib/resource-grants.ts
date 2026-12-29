// Who may use each resource of the company (ADR 0025), as the server says, shared by every screen that shows it.
// Only who manages connections can read or change it.
import { useEffect, useSyncExternalStore } from "react";

import { appResource, type ResourceKey } from "../../shared/resource-grants";
import { api } from "@/state/store";

export interface ReleaseState {
  all: boolean;
  bots: string[];
  /** Released to whole groups; absent where none is. */
  groups?: string[];
  /** The bots that get it by way of one of those groups, as the server says. */
  through?: string[];
}
export type ReleaseChoice = { scope: "all" } | { scope: "none" } | { scope: "bots"; bots: string[]; groups?: string[] };
export type Grants = Record<string, ReleaseState>;

/** The server keys an app by its canonical slug ("x" is Composio's "twitter"). */
export const appResourceOf = (slug: string): ResourceKey => {
  const normalized = slug.trim().toLowerCase();
  return appResource(normalized === "x" ? "twitter" : normalized);
};

/** Nothing read is nothing released. */
export const releasedTo = (grants: Grants | null, resource: ResourceKey, botId: string): boolean => {
  const state = grants?.[resource];
  return Boolean(state && (state.all || state.bots.includes(botId) || state.through?.includes(botId)));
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

export async function saveRelease(resource: ResourceKey, choice: ReleaseChoice): Promise<{ takesEffect?: "now" | "next-turn"; through?: string[] }> {
  const at = resource.indexOf(":");
  const answer = await api(`/api/resource-grants/${resource.slice(0, at)}/${encodeURIComponent(resource.slice(at + 1))}`, {
    method: "PUT", body: JSON.stringify(choice),
  }) as ReleaseState & { takesEffect?: "now" | "next-turn" };
  // A read that started before this save would bring the old answer back.
  generation += 1;
  inflight = null;
  const state: ReleaseState = { all: Boolean(answer.all), bots: answer.bots ?? [], ...(answer.groups ? { groups: answer.groups, through: answer.through ?? [] } : {}) };
  set({ grants: { ...cached.grants, [resource]: state }, error: false });
  return { ...(answer.takesEffect ? { takesEffect: answer.takesEffect } : {}), ...(state.through ? { through: state.through } : {}) };
}

/** One bot's answer, readable by whoever can see the bot: names and whether each is released to it. */
export interface BotResources {
  mcp: Array<{ name: string; released: boolean }>;
  /** `on` and what follows it only for who edits the bot: the accounts are those it uses, and never that there are others. */
  apps: Array<{ slug: string; released: boolean; on?: boolean; level?: "read" | "write"; accounts?: Array<{ id: string; name?: string }> }>;
  /** The apps each person connects for themselves, for who edits the bot. */
  personApps?: string[];
}
const ofBot = new Map<string, BotResources>();

async function loadBotResources(botId: string): Promise<void> {
  const answer = await api(`/api/bots/${botId}/resources`).catch(() => null) as Partial<BotResources> | null;
  if (!answer?.mcp || !answer.apps) return;
  ofBot.set(botId, { mcp: answer.mcp, apps: answer.apps, personApps: answer.personApps });
  set({ ...cached });
}

/** The same answer, whole, read again by whatever starts to show it: what the bot does with each app of the company, for who
 * edits it and is refused the company's list. Null until it came. */
export function useBotResourceList(botId: string): BotResources | null {
  useEffect(() => { void loadBotResources(botId); }, [botId]);
  return useSyncExternalStore(subscribe, () => ofBot.get(botId), () => undefined) ?? null;
}

/** Whether a resource is known to be withheld from the bot. While unread it says no: the server is what enforces,
 * and what it does not list (a person's own app, Email) is not the company's to release. */
export function useBotResources(botId: string | null): (kind: "mcp" | "app", name: string) => boolean {
  const grants = useSyncExternalStore(subscribe, snapshotGrants, snapshotGrants).grants;
  const answer = useSyncExternalStore(subscribe, () => (botId ? ofBot.get(botId) : undefined), () => undefined);
  useEffect(() => {
    if (botId) void loadBotResources(botId);
  }, [botId, grants]);
  return (kind, name) => (kind === "mcp"
    ? answer?.mcp.find((entry) => entry.name === name)
    : answer?.apps.find((entry) => appResourceOf(entry.slug) === appResourceOf(name)))?.released === false;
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
  ofBot.clear();
  set({ grants: null, error: false });
}
