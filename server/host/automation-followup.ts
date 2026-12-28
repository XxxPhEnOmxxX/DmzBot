// What a bot's trigger_info says of one automation's unattended work (ADR 0021, 6): what was refused and what waits for
// its responsible. Security invariants: never the conversation; what is acted on is its responsible's alone.
import { redactSecretsInText } from "../redact.ts";
import type { RoutineRun } from "../routines.ts";
import type { FollowUpResult } from "../../shared/automation-follow-up.ts";
import type { WorkLine } from "./automation-log.ts";
import type { PendingAction } from "./mandate-store.ts";

// The most lines one answer carries, to keep a tool result small; the Automations screen shows the rest.
const LINES = 20;
/** A tool's name; the route of a refused permission says nothing to a person. */
const toolName = (tool: string | undefined) => (tool && !tool.includes("/") ? tool : undefined);
const HOW_TO_ANSWER = "Only as the person asks: trigger action=allow or deny, with that wait's id as trigger_id. allow asks them on a card.";
const iso = (at: number) => new Date(at).toISOString();
/** A trigger_info result carries as many as its recent fires, cut to the same size. */
const TOOL_RESULTS = 5, TOOL_ANSWER_CHARS = 1_000;
const refusal = (one: WorkLine) => one.type === "mandate-refused" || one.type === "gate-refused";

export interface FollowUpSummary {
  /** Only with ids in `waiting`. */
  howToAnswer?: string;
  waiting: Array<{ id?: string; what: string; tool: string; reason: string; since: string; until?: string; yours: boolean; target?: string }>;
  refused: Array<{ what?: string; tool?: string; to?: string; reason?: string; at: string; times: number }>;
  results?: Array<{ at: string; status: string; answer?: string }>;
}

export interface FollowUpCounts { waiting: number; refused: number }

/** All that who only sees the automation in summary is told (ADR 0027): how many wait and how often it was refused. */
export function followUpCounts(id: string, records: { events: readonly WorkLine[]; pendings: readonly PendingAction[] }): FollowUpCounts {
  return {
    waiting: records.pendings.filter((one) => one.subject.id === id && one.state === "waiting").length,
    refused: records.events.filter((one) => one.subject.id === id && refusal(one)).reduce((sum, one) => sum + one.count, 0),
  };
}

/** The state and final answer of the runs `person` made and no list of theirs shows (Q758), newest first. The answer is
 * only a completed run's: a failed one's text may be its error. Another author's runs are never theirs. */
export function ownResults(id: string, person: string, runs: readonly RoutineRun[], seen: (run: RoutineRun) => boolean, max: number, chars: number): FollowUpResult[] {
  return runs.filter((run) => run.routineId === id && run.createdBy === person && !seen(run))
    .sort((a, b) => b.scheduledFor - a.scheduledFor).slice(0, max).map((run) => ({
      id: run.id, at: run.finishedAt ?? run.scheduledFor, status: run.status,
      ...(run.status === "completed" && run.output ? { answer: redactSecretsInText(run.output, run.botId).slice(0, chars) } : {}),
    }));
}

export function followUpOf(id: string, person: string, records: { events: readonly WorkLine[]; pendings: readonly PendingAction[]; runs?: readonly RoutineRun[]; seen?: (run: RoutineRun) => boolean; answerable?: boolean }): FollowUpSummary | null {
  const waiting = records.pendings.filter((one) => one.subject.id === id && one.state === "waiting").slice(-LINES).map((one) => ({
    // The id answers it (host/pending-tool.ts): only in a turn of the responsible's own that may.
    ...(records.answerable && one.responsible === person ? { id: one.id } : {}),
    what: one.cls, tool: one.tool, reason: one.reason, since: iso(one.at), ...(one.expiresAt === undefined ? {} : { until: iso(one.expiresAt) }), yours: one.responsible === person,
    ...(one.responsible === person && one.target ? { target: one.target } : {}),
  }));
  const refused = records.events.filter((one) => one.subject.id === id && refusal(one))
    .sort((a, b) => b.at - a.at).slice(0, LINES).map((one) => ({
      ...(one.cls ? { what: one.cls as string } : {}), ...(toolName(one.tool) ? { tool: one.tool } : {}), ...(one.tool === "coordinate_bots" && one.source ? { to: one.source } : {}), ...(one.reason ? { reason: one.reason } : {}), at: iso(one.at), times: one.count,
    }));
  const results = ownResults(id, person, records.runs ?? [], records.seen ?? (() => true), TOOL_RESULTS, TOOL_ANSWER_CHARS)
    .map(({ at, status, answer }) => ({ at: iso(at), status, ...(answer ? { answer } : {}) }));
  const howToAnswer = waiting.some((one) => "id" in one) ? { howToAnswer: HOW_TO_ANSWER } : {};
  return waiting.length || refused.length || results.length ? { ...howToAnswer, waiting, refused, ...(results.length ? { results } : {}) } : null;
}
