// What happens to a demand, decided from what happened. Pure: the store writes the patch and checks it again.
import { DEMAND_LIMITS, isClosed, type Demand, type DemandOwer, type DemandPatch } from "../../shared/demands.ts";
import { clip } from "../host/text-clip.ts";

/** When the bot names no date. */
export const DEFAULT_CHECK_MS = 24 * 60 * 60_000;

/** The demands one turn is woken for, at most. */
export const WAKE_BATCH = 10;
/** Wakes in a row that change nothing before the demand stalls. */
export const WAKE_LIMIT = 3;

/** What only the bot knows: who owes the next step, what is missing and when to look again. */
export interface Declared { owes: DemandOwer; need?: string; checkAt?: number; /** The question this turn leaves is counted already. */ counted?: boolean }

export interface TurnEnd {
  kind: "answered" | "asked" | "handed-on" | "refused" | "failed";
  declared?: Declared;
  /** The session's short state still lists something to do. */
  pending?: boolean;
}

export interface Refusal { refused: "closed" | "not-yours" }

const answersFor = (d: Demand): string | null => d.person ?? (d.requester.kind === "person" ? d.requester.ref : null);

/** Waits on the person who answers for it, or on someone outside when none is known. */
function waitOnPerson(d: Demand): DemandPatch {
  const person = answersFor(d);
  return person === null ? { status: "waiting", owes: "outside" } : { status: "waiting", owes: "person", person };
}

/** Counts the question that just left. */
const askedNow = (d: Demand, now: number): DemandPatch => ({ asked: d.asked + 1, askedAt: now });

/** Why it waits, once a failure no longer is the reason. */
function waitReason(d: Demand): Demand["reason"] {
  if (d.status !== "waiting") return null;
  return d.asked > 0 ? "question" : d.owes === "bot" ? "depends" : null;
}

const STALLED_BY_FAILURE: DemandPatch = { status: "stalled", reason: "failure", nextCheckAt: null };

/** The patch the end of a turn makes; empty when it changes nothing. */
export function afterTurn(d: Demand, end: TurnEnd, now: number): DemandPatch {
  if (isClosed(d.status) || d.status === "stalled") return {};
  const { declared } = end;
  const nextCheckAt = declared?.checkAt !== undefined && declared.checkAt > now ? declared.checkAt : now + DEFAULT_CHECK_MS;
  // The group's to assign: a turn that did not take it changes only when to look again.
  if (d.status === "unassigned") return { nextCheckAt };
  const need = declared?.need === undefined ? {} : { need: clip(declared.need, DEMAND_LIMITS.need) };
  switch (end.kind) {
    case "failed":
      return d.reason === "failure" ? STALLED_BY_FAILURE : { ...need, reason: "failure", nextCheckAt };
    case "refused": {
      const person = answersFor(d);
      return person === null ? STALLED_BY_FAILURE : { ...need, status: "authorization", owes: "person", person, reason: null, ...askedNow(d, now), nextCheckAt };
    }
    case "asked":
      return { ...need, ...waitOnPerson(d), reason: "question", ...askedNow(d, now), nextCheckAt };
    case "handed-on":
      return { ...need, status: "waiting", owes: "bot", reason: "depends", nextCheckAt };
    case "answered":
      // One that waits already does so by what was declared, or by what came after it.
      if (declared && d.status === "active") {
        const step: DemandPatch = declared.owes === "bot" ? { status: "active", owes: "bot" }
          : declared.owes === "person" ? waitOnPerson(d) : { status: "waiting", owes: "outside" };
        return { ...need, ...step, ...(step.owes === "person" ? { reason: "question", ...askedNow(d, now) } : { reason: null }), nextCheckAt };
      }
      if (d.status !== "active") return { reason: d.reason === "failure" ? waitReason(d) : d.reason, nextCheckAt };
      return end.pending ? { reason: null, nextCheckAt } : { status: "done", reason: null, nextCheckAt: null };
  }
}

/** The same, for a turn the server woke the bot for: one that leaves the demand as it was counts, and the third in a row
 * stalls it. With a step the person owes, such a turn asked again, and follow-up.ts says when to stop. A failure is counted
 * by its own rule. */
export function afterWake(d: Demand, end: TurnEnd, now: number): DemandPatch {
  const patch = afterTurn(d, end, now);
  if (Object.keys(patch).length === 0 || end.kind === "failed") return patch;
  if (end.kind === "answered" && end.declared && !end.declared.counted && d.status === "waiting" && d.owes === "person") return { ...patch, idleWakes: 0, ...askedNow(d, now) };
  if (end.kind !== "answered" || end.declared || (patch.status ?? d.status) !== d.status) return { ...patch, idleWakes: 0 };
  if (d.owes === "person") return { ...patch, idleWakes: 0, ...askedNow(d, now) };
  return d.idleWakes >= WAKE_LIMIT ? { status: "stalled", reason: "limit", nextCheckAt: null } : patch;
}

/** Only who owes the step closes it. The server does for what it saw happen, whoever owes it. */
export function close(d: Demand, by: DemandOwer | "server", evidence = ""): DemandPatch | Refusal {
  if (isClosed(d.status)) return { refused: "closed" };
  if (by !== "server" && (d.status === "unassigned" || by !== d.owes)) return { refused: "not-yours" };
  const said = clip(evidence, DEMAND_LIMITS.evidence);
  return { status: said ? "done" : "unconfirmed", evidence: said, reason: null, nextCheckAt: null };
}

/** It closed in the turn it opened in, so no board shows it: every turn that leaves one open writes a version. */
export const isQuiet = (d: Demand): boolean => (d.status === "done" || d.status === "unconfirmed") && d.version === 2;

/** Urgent first, then the earlier due date, then arrival. */
export function byUrgency(a: Demand, b: Demand): number {
  const due = (d: Demand) => d.dueAt ?? Number.MAX_SAFE_INTEGER;
  return Number(b.urgent) - Number(a.urgent) || due(a) - due(b) || a.createdAt - b.createdAt;
}
