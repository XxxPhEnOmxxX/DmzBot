// What a group→group link's responsibles read of it (2026-12-13-14, L10b): each request and the answer written for it,
// cut out of the conversation that answers the link. Security invariant: nothing else of that conversation leaves it: no
// activity, tool, attachment or text written along the way.
import type { LinkExchange } from "../../shared/agent-link-view.ts";

export interface ExchangeLine {
  at: number;
  role: string;
  kind: string;
  text?: string;
  from?: { botId: string };
  roomRequest?: { id: string; phase: "request" | "result" };
  /** On a request line: its answer reached who asked (turn.ts `delivered`). */
  deliveredBack?: true;
}

/** An answer shows only for a request marked delivered: one that was cut on the way, or is still being written, is not
 * what the asking group got. */
export function exchangeOf(lines: readonly ExchangeLine[], redact: (text: string) => string): LinkExchange[] {
  const found: LinkExchange[] = [];
  let delivered = false;
  for (const line of lines) {
    if (line.roomRequest?.phase === "request") {
      delivered = line.deliveredBack === true;
      found.push({ at: line.at, request: redact(line.text ?? "") });
    } else if (delivered && line.role === "bot" && line.kind === "text" && !line.from && !line.roomRequest && line.text?.trim()) {
      found[found.length - 1]!.answer = redact(line.text);
    }
  }
  return found;
}
