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
}

export function exchangeOf(lines: readonly ExchangeLine[], { busy, redact }: { busy: boolean; redact(text: string): string }): LinkExchange[] {
  const found: LinkExchange[] = [];
  for (const line of lines) {
    if (line.roomRequest?.phase === "request") found.push({ at: line.at, request: redact(line.text ?? "") });
    else if (found.length && line.role === "bot" && line.kind === "text" && !line.from && !line.roomRequest && line.text?.trim()) {
      found[found.length - 1]!.answer = redact(line.text);
    }
  }
  if (busy && found.length) delete found[found.length - 1]!.answer;
  return found;
}
