// The short state of each session of work, kept as its turns go (work-lines/session-state.ts).
import type { RuntimeEvent } from "../contracts.ts";
import type { SideJobs } from "../side-jobs.ts";
import type { Message, Store } from "../store.ts";
import type { TurnStops } from "../turn-outcome.ts";
import { type BlockedBy, createSessionStates, type SessionStatesDeps, type TurnRecord } from "../work-lines/session-state.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface LineStatesDeps extends Pick<SessionStatesDeps, "log" | "timeoutMs" | "written"> {
  lines: Pick<WorkLinesHost, "registry">;
  store: Pick<Store, "activePath" | "messagesFor" | "botByThread">;
  sideJobs: Pick<SideJobs, "text">;
  stops: Pick<TurnStops, "read">;
  /** Gives a conversation of a person or a room its line, as its turn starts. */
  place?(threadId: string): void;
  /** Whether the lines of people and rooms get their words, a call of a model for each turn; those of channels always do. */
  allWritten?(): boolean;
  /** Whether a person stopped this turn. */
  stopped(threadId: string, turnId?: string): boolean;
}

/** The rows of a turn, from the end of the turn before it: what it was asked has no turn of its own. */
export function turnRecords(path: readonly Message[], turnId: string): TurnRecord[] | null {
  const first = path.findIndex((row) => row.turnId === turnId);
  if (first < 0) return null;
  const last = path.findLastIndex((row) => row.turnId === turnId), before = path.slice(0, first).findLastIndex((row) => row.turnId !== undefined);
  return path.slice(before + 1, last + 1).flatMap((row): TurnRecord[] => {
    if (row.kind === "text" && row.text?.trim()) return [{ role: row.role === "user" ? "request" : "reply", text: row.text }];
    // An activity without an item is one of our own lines, not a tool.
    return row.kind === "activity" && row.tool?.itemId ? [{ role: "tool", text: `${row.tool.name}: ${row.tool.ok === false ? "failed" : "ok"}` }] : [];
  });
}

/** What an open card of this conversation waits for. */
export function openAsk(messages: readonly Message[]): "question" | "approval" | null {
  const card = messages.findLast(({ card, inbox }) => card?.requestId && !inbox && !card.answered && !card.dismissed && !card.expired)?.card;
  return card ? (card.requestType === "permission" ? "approval" : "question") : null;
}

export function createLineStates({ lines, store, sideJobs, stops, stopped, place, allWritten, ...more }: LineStatesDeps) {
  const ended = new Map<string, BlockedBy | null>();
  const states = createSessionStates({
    ...more, lines: () => lines.registry(),
    turn: (threadId, turnId) => turnRecords(store.activePath(threadId), turnId),
    blockedBy: (threadId) => openAsk(store.messagesFor(threadId)) ?? ended.get(threadId) ?? null,
    writer: (threadId) => { const origin = lines.registry()?.lineOfThread(threadId)?.origin; if ((origin === "person" || origin === "room") && !allWritten?.()) return null; const bot = store.botByThread(threadId); return bot ? sideJobs.text("line-state", bot.id, { threadId })?.generateText ?? null : null; },
  });
  const isSession = (threadId: string): boolean => Boolean(lines.registry()?.lineOfThread(threadId));
  /** After everyone else heard the event, so its cards are there. It must not fail the turn it only describes. */
  const after = (work: () => void) => queueMicrotask(() => { try { work(); } catch (error) { console.error(`session state: ${error instanceof Error ? error.name : "error"}`); } });

  return {
    writing: states.writing,
    onEvent(event: RuntimeEvent): void {
      const { threadId } = event;
      if (!["turn.started", "request.opened", "request.resolved", "turn.completed"].includes(event.type)) return;
      if (event.type === "turn.started") place?.(threadId);
      if (!isSession(threadId)) return;
      if (event.type === "turn.started") { ended.delete(threadId); states.started(threadId); }
      else if (event.type !== "turn.completed") after(() => { states.asked(threadId); });
      else {
        const { turnId } = event, byPerson = stopped(threadId, turnId) || event.stopReason === "interrupted";
        ended.set(threadId, event.ok || byPerson ? null : stops.read(threadId, turnId)?.flags?.limit ? "limit" : "failure");
        after(() => { if (turnId) void states.noteTurn(threadId, turnId); ended.delete(threadId); });
      }
    },
  };
}
