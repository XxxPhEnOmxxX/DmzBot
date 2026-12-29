// The operation view of the Studio (2026-12-27-87): the lines of work the server lists for whoever asks, and nothing else.
// Security: opening someone else's line is written down (ADR 0034), so only the list is read here. Never one line's detail.
import type { LinesPage } from "../../../shared/work-lines";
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
