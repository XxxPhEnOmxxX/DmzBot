// How each request over a link stands (2026-12-13-14, L12a), read from the conversation that answers it. Security
// invariant: only times, states and counts leave here: never a text, a recipient, a subject or what was refused.
import type { LinkRequest } from "../../shared/agent-link-view.ts";

export interface RequestLine {
  at: number;
  role: string;
  kind: string;
  text?: string;
  roomRequest?: { id: string; phase: "request" | "result" };
  /** On a request line: its answer reached who asked (turn.ts `delivered`). */
  deliveredBack?: true;
  /** A notice's key (server/chat-notices.ts). */
  tool?: { nameCode?: string; name?: string };
}

const COUNTED: Record<string, "refused" | "sent" | "drafted" | "events"> = {
  "chat.notice.linkRefused": "refused", "chat.notice.linkSent": "sent", "chat.notice.linkDrafted": "drafted", "chat.notice.linkEventMade": "events",
};

/** `busy`: the conversation is working, which only its last request can be the reason of. */
export function requestsOf(lines: readonly RequestLine[], { from, busy }: { from: string; busy: boolean }): LinkRequest[] {
  const found: LinkRequest[] = [];
  for (const line of lines) {
    if (line.roomRequest?.phase === "request") {
      found.push({ at: line.at, from, state: line.deliveredBack ? "answered" : "unanswered" });
      continue;
    }
    const last = found.at(-1), what = line.kind === "activity" ? COUNTED[line.tool?.nameCode ?? ""] : undefined;
    if (last && what) last[what] = (last[what] ?? 0) + 1;
  }
  const last = found.at(-1);
  if (busy && last?.state === "unanswered") last.state = "running";
  return found;
}
