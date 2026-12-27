// The demands of this server's work (demands/lifecycle.ts): whose line each is owed in, whom it is for, and what ends or
// goes with it. Nothing is opened nor written while the single line is off.
import type { GroupGoalRunStatus } from "../../shared/group-goal-run.ts";
import { BOT_MANAGERS_KEY } from "../audience.ts";
import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud-sharing.ts";
import { type DemandLifecycle, type DemandLine, openDemandLifecycle } from "../demands/lifecycle.ts";
import type { RuntimeStore } from "../runtime/store.ts";
import type { Store } from "../store.ts";
import type { EventChannelThreads } from "./event-channel-thread.ts";
import type { createTurnActors } from "./turn-actor.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface DemandsHostDeps {
  /** `features.singleLine`, as it was at the start. */
  on: boolean;
  lines: Pick<WorkLinesHost, "registry">;
  store: Pick<Store, "onChange">;
  actors: Pick<ReturnType<typeof createTurnActors>, "turnActorOf" | "automationOf">;
  /** A root that only holds what a turn's credentials hand out: nobody asked for anything in it. */
  standIn(root: string): boolean;
  /** Whether the words of this session's state are being written. */
  writing(threadId: string): boolean;
  /** Whether a run of the queue goes on in this conversation, one that is ending included. */
  active(threadId: string): boolean;
  workDone: EventChannelThreads["workDone"];
}

/** A run whose turn just ended is still active for a moment. */
const ENDING_MS = 1_000;
const PERSON = /^p_[\w-]{22}$/;
/** They look like a person's key and are nobody's, so none has a line. */
const NOBODY: ReadonlySet<string> = new Set([CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY, BOT_MANAGERS_KEY]);
const known = (person: string | null): person is string => person !== null && PERSON.test(person) && !NOBODY.has(person);

export function createDemandsHost({ on, lines, store, actors, standIn, writing, active, workDone }: DemandsHostDeps) {
  let life: DemandLifecycle | undefined;

  function lineOf({ bot, thread, room, person }: { bot: string; thread: string; room?: string; person: string | null }): DemandLine | null {
    const registry = lines.registry();
    if (!registry) return null;
    const line = registry.lineOfThread(thread)
      ?? (room !== undefined ? registry.lineFor({ bot, origin: "room", source: "", ref: room }) : known(person) ? registry.lineFor({ bot, origin: "person", source: "", ref: person }) : null);
    return line && { id: line.id, label: line.label ?? "", session: line.origin !== "person" && line.origin !== "room" };
  }

  function sessionDone(thread: string, outcome: "done" | "cancelled", again = true): void {
    if (active(thread)) {
      // One that began meanwhile has a demand of its own, which ends the session when it closes.
      if (again) setTimeout(() => {
        try { if (life?.demands.openIn(thread).length === 0) sessionDone(thread, outcome, false); } catch (error) { console.error(`demands: session not ended (${error instanceof Error ? error.name : "error"})`); }
      }, ENDING_MS).unref?.();
      return;
    }
    workDone(thread, outcome);
  }

  const open = (runtime: RuntimeStore): DemandLifecycle => {
    const opened = openDemandLifecycle(runtime, {
      now: Date.now, lineOf, sessionDone, log: (line) => { console.error(`demands: ${line}`); },
      who({ id, assignee: { destination: { threadId } } }) {
        if (standIn(id)) return null;
        const person = actors.turnActorOf(threadId, id), automation = actors.automationOf(threadId, id);
        return { person: known(person) ? person : null, ...(automation === undefined ? {} : { automation }) };
      },
      words: { writing, pending: (thread) => (lines.registry()?.stateOf(thread)?.pending.length ?? 0) > 0 },
    });
    store.onChange((change) => {
      if (change.type === "thread.deleted") opened.threadGone(change.threadId);
      else if (change.type === "bot.deleted") opened.botGone(change.botId);
    });
    life = opened;
    return opened;
  };

  return {
    /** For the coordinator, which has the store they are kept in. */
    ...(on ? { open } : {}),
    wordsWritten: (threadId: string): void => { life?.wordsWritten(threadId); },
    goalEnded: (threadId: string, runId: string, status: Exclude<GroupGoalRunStatus, "working">): void => { life?.goalEnded(threadId, runId, status); },
    /** The demands of the turns running in this conversation. */
    ofTurn: (threadId: string): string[] => life?.demandsOfTurn(threadId) ?? [],
  };
}
