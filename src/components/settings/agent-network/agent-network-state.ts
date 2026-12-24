// The agents' internet access (2026-12-14-28): the contracts of GET and PUT /api/agent-network and of
// GET /api/agent-network/destinations, the list a person edits, and the pages of reached destinations
import { t } from "@/lib/i18n";

export type AgentNetworkMode = "free" | "allowlist";
export interface AgentNetworkPolicy { mode: AgentNetworkMode; destinations: string[] }
/** `bot` is the bot's id; `person` is the key of who asked, or null when nobody did. */
export interface ReachedDestination { host: string; port: number; bot: string; person: string | null; count: number; lastAt: string }
export interface ReachedPage { destinations: ReachedDestination[]; next?: string }

export const POLICY_PATH = "/api/agent-network";
export const REACHED_PAGE_SIZE = 50;

export function reachedPath(cursor?: string): string {
  const base = `${POLICY_PATH}/destinations?limit=${REACHED_PAGE_SIZE}`;
  return cursor === undefined ? base : `${base}&cursor=${encodeURIComponent(cursor)}`;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** What a destination is, the server decides; here only an empty one and a repeat are caught. */
export function withDestination(list: readonly string[], text: string): { list: string[] } | { error: "empty" | "duplicate" } {
  const destination = text.trim();
  if (!destination) return { error: "empty" };
  if (list.some((existing) => same(existing, destination))) return { error: "duplicate" };
  return { list: [...list, destination] };
}

export function withoutDestination(list: readonly string[], destination: string): string[] {
  return list.filter((existing) => existing !== destination);
}

/** A bot's own list as PATCH sends it: an emptied list goes as null, so the server's policy applies again. */
export function networkAllowPatch(list: readonly string[]): { networkAllow: string[] | null } {
  return { networkAllow: list.length ? [...list] : null };
}

export function destinationText({ host, port }: { host: string; port: number }): string {
  return `${host.includes(":") ? `[${host}]` : host}:${port}`;
}

export function personLabel(key: string | null, people: readonly { key?: string; name: string }[] | undefined): string | null {
  if (key === null) return null;
  return people?.find((person) => person.key === key)?.name ?? t("agentNetwork.someone");
}

export function botLabel(id: string, bots: readonly { id: string; name: string }[]): string {
  return bots.find((bot) => bot.id === id)?.name ?? t("agentNetwork.otherBot");
}

export type ReachedState =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; rows: ReachedDestination[]; next?: string; more: "idle" | "loading" | "failed" };

export type ReachedAction =
  | { type: "loaded"; page: ReachedPage }
  | { type: "failed" }
  | { type: "reload" }
  | { type: "more" }
  | { type: "moreLoaded"; page: ReachedPage }
  | { type: "moreFailed" };

const rowKey = (row: ReachedDestination) => `${row.host}\u0000${row.port}\u0000${row.bot}\u0000${row.person ?? ""}`;

function withNext(rows: ReachedDestination[], page: ReachedPage): ReachedState {
  return page.next === undefined ? { status: "ready", rows, more: "idle" } : { status: "ready", rows, next: page.next, more: "idle" };
}

export function reachedReducer(state: ReachedState, action: ReachedAction): ReachedState {
  switch (action.type) {
    case "loaded": return withNext(action.page.destinations, action.page);
    case "failed": return { status: "failed" };
    case "reload": return { status: "loading" };
    case "more": return state.status === "ready" ? { ...state, more: "loading" } : state;
    case "moreFailed": return state.status === "ready" ? { ...state, more: "failed" } : state;
    case "moreLoaded": {
      if (state.status !== "ready") return state;
      const seen = new Set(state.rows.map(rowKey));
      return withNext([...state.rows, ...action.page.destinations.filter((row) => !seen.has(rowKey(row)))], action.page);
    }
  }
}
