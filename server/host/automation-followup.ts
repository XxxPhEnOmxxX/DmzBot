// What a bot's trigger_info says of one automation's unattended work (ADR 0021, 6): what was refused and what waits for
// its responsible. Security invariants: never the conversation; what is acted on is its responsible's alone.
import type { WorkLine } from "./automation-log.ts";
import type { PendingAction } from "./mandate-store.ts";

// The most lines one answer carries, to keep a tool result small; the Automations screen shows the rest.
const LINES = 20;
/** A tool's name; the route of a refused permission says nothing to a person. */
const toolName = (tool: string | undefined) => (tool && !tool.includes("/") ? tool : undefined);
const iso = (at: number) => new Date(at).toISOString();

export interface FollowUpSummary {
  waiting: Array<{ what: string; tool: string; reason: string; since: string; until: string; yours: boolean; target?: string }>;
  refused: Array<{ what?: string; tool?: string; reason?: string; at: string; times: number }>;
}

export function followUpOf(id: string, person: string, records: { events: readonly WorkLine[]; pendings: readonly PendingAction[] }): FollowUpSummary | null {
  const waiting = records.pendings.filter((one) => one.subject.id === id && one.state === "waiting").slice(-LINES).map((one) => ({
    what: one.cls, tool: one.tool, reason: one.reason, since: iso(one.at), until: iso(one.expiresAt), yours: one.responsible === person,
    ...(one.responsible === person && one.target ? { target: one.target } : {}),
  }));
  const refused = records.events.filter((one) => one.subject.id === id && (one.type === "mandate-refused" || one.type === "gate-refused"))
    .sort((a, b) => b.at - a.at).slice(0, LINES).map((one) => ({
      ...(one.cls ? { what: one.cls as string } : {}), ...(toolName(one.tool) ? { tool: one.tool } : {}), ...(one.reason ? { reason: one.reason } : {}), at: iso(one.at), times: one.count,
    }));
  return waiting.length || refused.length ? { waiting, refused } : null;
}
