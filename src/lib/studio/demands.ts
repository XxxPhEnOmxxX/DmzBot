// The demand boards of the Studio (2026-12-27-87): which board the node in focus has, its columns, and the routes it reads.
import { DEMAND_STATUSES, isClosed, type DemandReply, type DemandSeen, type DemandsPage } from "../../../shared/demands";
import { parseNodeId } from "../../../shared/studio";
import { api } from "@/state/api";

export const COLUMNS = DEMAND_STATUSES.filter((status) => !isClosed(status));
export type Column = (typeof COLUMNS)[number];

/** The board of a bot or of a group in focus; of the person for anything else. */
export function boardPath(focus: string | null): string {
  const node = focus === null ? null : parseNodeId(focus);
  if (node?.kind === "bot") return `/api/bots/${encodeURIComponent(node.id)}/demands`;
  if (node?.kind === "unit") return `/api/org/units/${encodeURIComponent(node.id)}/demands`;
  return "/api/demands/mine";
}

/** Each page from the first, as many as were asked for. */
export async function readBoard(path: string, pages: number, closed: boolean, signal: AbortSignal): Promise<DemandsPage> {
  const demands: DemandSeen[] = [];
  let total = 0;
  for (let page = 0; page < pages; page++) {
    const next = await api<DemandsPage>(`${path}?page=${page}${closed ? "&closed=1" : ""}`, { background: true, signal });
    demands.push(...next.demands);
    total = next.total;
    if (demands.length >= total) break;
  }
  return { demands, total };
}

/** Security: the server writes down an operator's opening. Called from a click or an action, never from focus or hover. */
export const openDemand = (id: string) => api<DemandReply>(`/api/demands/${encodeURIComponent(id)}`);
export const actOnDemand = (id: string, body: object) =>
  api<DemandReply>(`/api/demands/${encodeURIComponent(id)}/actions`, { method: "POST", body: JSON.stringify(body) });
