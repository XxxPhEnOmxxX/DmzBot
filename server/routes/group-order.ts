import type { VisibleSet } from "../bot-visibility.ts";
import type { PersonBotOrder } from "../host/person-bot-order.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { Store } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface GroupOrderRouteDeps {
  store: Pick<Store, "group" | "groups" | "reorderGroups">;
  /** The same filter the room listing applies to this caller. */
  visibleFor(auth: RequestAuth): VisibleSet;
  /** As the bots' `own` (bot-order.ts): in server mode a person's reorder is their own list, told to them alone. */
  own?: { person(auth: RequestAuth): string | null; order: PersonBotOrder; told(person: string, groupIds: string[]): void };
}

const INVALID = "groupIds must be a non-empty array of distinct room ids";

/** The order rooms are listed in the sidebar: one for every client, and in server mode each person's own. A reorder names only the rooms it moves
 * (shared/bot-order.ts): they take the places they already hold together, and every other room keeps its place. */
export function createGroupOrderRoutes(deps: GroupOrderRouteDeps): RouteHandler {
  const { store, visibleFor } = deps;
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== "/api/groups/order" || method !== "PUT") return PASS;
    const body = await readBody(req);
    const groupIds: unknown = body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).every((key) => key === "groupIds")
      ? (body as { groupIds?: unknown }).groupIds : undefined;
    if (!Array.isArray(groupIds) || !groupIds.length || groupIds.some((id) => typeof id !== "string" || !id) || new Set(groupIds).size !== groupIds.length) {
      return json(res, 400, { error: INVALID });
    }
    // A hidden room gets the same answer as a missing one, so the id list cannot probe the workspace.
    const visible = visibleFor(auth);
    for (const id of groupIds as string[]) {
      if (!store.group(id) || !visible.group(id)) return json(res, 400, { error: `unknown room: ${id}` });
    }
    const person = deps.own?.person(auth) ?? null;
    const groups = person ? deps.own!.order.rooms.reorder(person, store.groups, groupIds as string[]) : store.reorderGroups(groupIds as string[]);
    if (!groups) return json(res, 400, { error: INVALID });
    const shown = groups.filter((group) => visible.group(group.id)).map((group) => group.id);
    if (person) deps.own!.told(person, shown);
    return json(res, 200, { groupIds: shown });
  };
}
