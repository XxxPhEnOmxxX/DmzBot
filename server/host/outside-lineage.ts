// Security invariant: work an outside event drives (a webhook's run, or a turn started from an outside request) is told
// apart from a person's own, so what must come from a person (a wait, a check-back, a routine's author) is never taken
// from it. Whether a turn is outside work is read from the run it belongs to and from the origin the harness recorded.
import { eventOrigin, type WorkOrigin } from "../peer-provenance.ts";
import type { RoutineRun } from "../routines.ts";
import type { TaskRecord } from "../store.ts";
import type { OutsideSource } from "../turn-taint.ts";

/** An outside event started this run: every webhook-kind run but the follow-up of a wait a person's own turn set, which is
 * that person's work still. A wait with no such record (an older one, or one a turn that proved nothing set) stays outside. */
export const outsideEvent = (run: Pick<RoutineRun, "triggerSource" | "eventSource" | "waitSetBy">): boolean =>
  run.triggerSource === "webhook" && !(run.eventSource === "wait" && run.waitSetBy !== undefined);

export interface OutsideLineageDeps {
  activeRun(threadId: string): RoutineRun | null;
  /** The origin of the request this conversation works on, as the harness recorded it when its turn started. */
  requestOrigin(threadId: string): WorkOrigin | undefined;
  /** Someone outside, linked to nobody, writes in this conversation by a messenger. */
  contact?(threadId: string): boolean;
}

export function createOutsideLineage(deps: OutsideLineageDeps) {
  const contact = (threadId: string): boolean => deps.contact?.(threadId) === true;
  const eventRun = (threadId: string): boolean => { if (contact(threadId)) return true; const run = deps.activeRun(threadId); return run !== null && outsideEvent(run); };

  /** An outside event drove the work this conversation's turn is doing: its run, or the request that turn started with.
   * Asked while that turn runs: between turns the request is the one before. */
  const eventTurn = (threadId: string): boolean => eventRun(threadId) || eventOrigin(deps.requestOrigin(threadId));

  /** What this conversation's run has read before its turn starts: its event, or what its script was woken with. */
  const bornRead = (threadId: string): OutsideSource | null => (contact(threadId) ? { kind: "messenger" } : eventRun(threadId) ? { kind: "event" } : deps.activeRun(threadId)?.outside ? { kind: "script" } : null);

  return { eventRun, eventTurn, bornRead };
}

type Born = Pick<TaskRecord, "outside" | "botApi" | "openedBy" | "origin" | "sideOf">;

/** This conversation was opened by a webhook's delivery, an entry channel or an outside contact, or came out of one that was. A fact of the
 * conversation, whoever writes in it, so what its bot is told by it never changes from turn to turn. Not the Bot API's. */
export function outsideBorn(threadId: string, task: (threadId: string) => Born | undefined): boolean {
  const seen = new Set<string>();
  for (let at: string | undefined = threadId; at !== undefined && !seen.has(at);) {
    seen.add(at);
    const born = task(at);
    if (!born) return false;
    if (born.outside ? !born.botApi : born.openedBy?.kind === "channel" || born.openedBy?.kind === "contact") return true;
    at = born.openedBy?.threadId ?? born.openedBy?.parentThreadId ?? born.origin?.threadId ?? born.sideOf;
  }
  return false;
}
