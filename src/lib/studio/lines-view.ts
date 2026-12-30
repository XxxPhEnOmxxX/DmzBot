// The operation view of the Studio (2026-12-27-87): the lines of work the server lists for whoever asks, and nothing else.
// Security: opening someone else's line is written down (ADR 0034), so only the list is read here. Never one line's detail.
import type { LineActed, LineActionName, LineCounts, LineDetail, LineOperationView, LineReplySent, LinesPage } from "../../../shared/work-lines";
import { api, ApiError } from "@/state/api";

/** Each page from the first, as many as were asked for. Empty for a bot with nothing to show this reader. */
export async function readLines(botId: string, pages: number, signal: AbortSignal): Promise<LinesPage> {
  const lines: LinesPage["lines"] = [];
  let total = 0;
  for (let page = 0; page < pages; page++) {
    let next: LinesPage;
    try {
      next = await api<LinesPage>(`/api/bots/${encodeURIComponent(botId)}/lines?page=${page}`, { background: true, signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return { lines: [], total: 0 };
      throw error;
    }
    lines.push(...next.lines);
    total = next.total;
    if (lines.length >= total) break;
  }
  return { lines, total };
}

/** The bot's counts, or null for whom the server does not answer them. */
export const readCounts = (botId: string, signal: AbortSignal): Promise<LineCounts | null> =>
  api<LineOperationView>(`/api/bots/${encodeURIComponent(botId)}/lines/counts?limit=1`, { background: true, signal }).then(({ counts }) => counts, () => null);

/** One line as the list has it now, which records nothing. Null: it is not for this reader any more. */
export async function readListed(botId: string, lineId: string, signal: AbortSignal): Promise<LinesPage["lines"][number] | null> {
  for (let page = 0, seen = 0; ; page++) {
    let next: LinesPage;
    try {
      next = await api<LinesPage>(`/api/bots/${encodeURIComponent(botId)}/lines?page=${page}`, { background: true, signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
    const found = next.lines.find(({ id }) => id === lineId);
    seen += next.lines.length;
    if (found || !next.lines.length || seen >= next.total) return found ?? null;
  }
}

/** Security: for someone else's line this is written down each time. Called from a click or an action alone. */
export function openLine(botId: string, lineId: string, ask: { session?: string; before?: string } = {}) {
  const query = new URLSearchParams(Object.entries(ask)).toString();
  return api<LineDetail>(`/api/bots/${encodeURIComponent(botId)}/lines/${encodeURIComponent(lineId)}${query ? `?${query}` : ""}`);
}

export const actOnLine = (botId: string, lineId: string, body: { action: LineActionName; text?: string; session?: string }) =>
  api<LineActed>(`/api/bots/${encodeURIComponent(botId)}/lines/${encodeURIComponent(lineId)}/actions`, { method: "POST", body: JSON.stringify(body) });

/** What whoever took the line over writes to who it is with. The same `sendId` again is the same message. */
export const replyOnLine = (botId: string, lineId: string, body: { text: string; sendId: string }) =>
  api<LineReplySent>(`/api/bots/${encodeURIComponent(botId)}/lines/${encodeURIComponent(lineId)}/reply`, { method: "POST", body: JSON.stringify(body) });
