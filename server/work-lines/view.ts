// How a line of work is told: where it stands, and its conversation with nothing a tool was given or answered.
import type { LineMessage, LineOut, LineView } from "../../shared/work-lines.ts";
import type { Message } from "../store.ts";
import { leading } from "./board.ts";
import type { Line, LineSession } from "./lines.ts";
import type { SessionState } from "./session-state.ts";

/** Of its open sessions, or of all when none is: one at work says the line is, or one that waits its turn, and the latest that waits says for what. */
export function lineView(line: Line, sessions: readonly LineSession[], stateOf: (thread: string) => SessionState | null, name: string | null, person: string, hold: { paused: boolean; taken: LineView["taken"] }, handedOn: LineView["handedOn"]): LineView {
  const open = sessions.filter(({ endedAt }) => endedAt === null);
  const states = (open.length ? open : sessions).flatMap(({ thread }) => stateOf(thread) ?? []).sort((a, b) => b.at - a.at);
  const told = leading(states), opened = sessions.reduce((last, { openedAt }) => Math.max(last, openedAt), line.createdAt);
  return {
    id: line.id, origin: line.origin, label: line.label, name, mine: line.origin === "person" && line.ref === person, sessions: sessions.length,
    status: told?.status ?? null, blocked: states.find(({ blocked }) => blocked !== null)?.blocked ?? (hold.paused ? "paused" : null), paused: hold.paused, taken: hold.taken, handedOn, since: told?.at ?? opened,
  };
}

export function lineMessage({ id, at, role, kind, text, from, sender, operator, tool, card, attachments }: Message, out: LineOut | null = null): LineMessage {
  const files = attachments?.flatMap((file) => ("name" in file && file.name ? [file.name] : []));
  return {
    id, at, role, kind, ...(text ? { text } : {}), ...(from?.name ? { by: from.name } : operator ? { ...(sender?.name ? { by: sender.name } : {}), operator: true as const } : {}),
    ...(tool ? { tool: { name: tool.label ?? tool.name, ...(tool.ok === undefined ? {} : { ok: tool.ok }) } } : {}),
    ...(card ? { card: { title: card.title, ...(card.subtitle ? { subtitle: card.subtitle } : {}), ...(card.requestId ? { requestId: card.requestId } : {}),
      ...(card.answered ? { answered: String(card.answered) } : {}), ...(card.autoApplied ? { autoApplied: true as const } : {}) } } : {}),
    ...(files?.length ? { files } : {}), ...(out ? { out } : {}),
  };
}
