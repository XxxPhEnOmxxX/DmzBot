import { useSyncExternalStore } from "react";
import type { RuntimeEvent } from "../../shared/runtime-events";
import type { Activity, Expression } from "../lib/ipe-motion/types";
import type { MascotState } from "../lib/mascot";

type Thread = { threadId?: string; activity?: string; busy?: boolean; waitingForTeammates?: boolean };
export type IpeProfile = Thread & { id?: string; tasks?: readonly Thread[]; failed?: boolean };
type Status = { activity: Activity; started?: number };
type Turn = Status & { id: string; ended?: boolean; stopping?: boolean; requests: Map<string, Activity>; denied?: boolean; timer?: ReturnType<typeof setTimeout> };
const priority: Activity[] = ["error", "permission", "working", "thinking", "waiting", "interrupted", "success", "idle"];
const turns = new Map<string, Turn>();
const seen = new Set<string>();
const listeners = new Map<string, Set<() => void>>();
let online = true;
const notify = (thread: string) => listeners.get(thread)?.forEach(fn => fn());

export function resetIpe(connected = true) {
  for (const turn of turns.values()) clearTimeout(turn.timer);
  turns.clear();
  seen.clear();
  online = connected;
  for (const key of listeners.keys()) notify(key);
}

export function interruptIpe(thread: string | undefined) {
  if (!thread) return;
  const turn = turns.get(thread);
  if (!turn || turn.ended) return;
  turn.activity = "interrupted";
  turn.stopping = true;
  turn.requests.clear();
  notify(thread);
}

export function resumeIpe(thread: string | undefined) {
  const turn = thread ? turns.get(thread) : undefined;
  if (!turn?.stopping || turn.ended) return;
  turn.stopping = false;
  turn.activity = "working";
  notify(thread!);
}

export function noteIpe(event: RuntimeEvent, replay: boolean) {
  const { threadId: thread, turnId: id, eventId } = event;
  if (!id || !eventId || replay || !online) return;
  const key = JSON.stringify([thread, id, event.type === "turn.started" ? "start" : eventId]);
  if (seen.has(key)) return;
  const turn = turns.get(thread);
  if (event.type === "turn.started") {
    if (turn?.id === id) return;
    clearTimeout(turn?.timer);
    turns.delete(thread);
    turns.set(thread, { id, activity: "thinking", requests: new Map() });
    if (turns.size > 500) {
      const oldest = turns.keys().next().value!;
      clearTimeout(turns.get(oldest)?.timer);
      turns.delete(oldest);
      notify(oldest);
    }
  } else {
    if (!turn || turn.id !== id || turn.ended) return;
    if (turn.stopping && !["turn.completed", "cap.exhausted", "session.exited"].includes(event.type)) return;
    switch (event.type) {
      case "request.opened":
        turn.requests.set(event.requestId ?? "", event.requestType === "permission" ? "permission" : "waiting");
        break;
      case "request.resolved":
        turn.requests.delete(event.requestId ?? "");
        if (event.behavior === "deny") turn.denied = true;
        break;
      case "turn.progress":
      case "content.delta": {
        const next = event.type === "content.delta" && event.streamKind === "reasoning_text" ? "thinking" : "working";
        if (turn.activity === next) return;
        turn.activity = next;
        break;
      }
      case "cap.exhausted":
      case "session.exited":
      case "turn.completed": {
        turn.ended = true;
        turn.requests.clear();
        if (event.type !== "turn.completed") turn.activity = "error";
        else if (turn.stopping || event.stopReason === "interrupted") turn.activity = "interrupted";
        else if (!event.ok || event.denials?.length || turn.denied) turn.activity = "error";
        else if (event.completionSucceeded === true) {
          turn.activity = "success";
          turn.started = performance.now();
          turn.timer = setTimeout(() => {
            if (turns.get(thread) !== turn) return;
            turn.activity = "idle";
            delete turn.started;
            notify(thread);
          }, 1800);
        } else turn.activity = "idle";
        break;
      }
      default: return;
    }
  }
  seen.add(key);
  if (seen.size > 4096) seen.delete(seen.values().next().value!);
  notify(thread);
}

const stateActivity: Partial<Record<MascotState, Activity>> = {
  working: "working", searching: "working", thinking: "thinking", alerting: "error", curious: "waiting",
};
const stateExpression: Partial<Record<MascotState, Expression>> = {
  sleeping: "sleepy", drowsy: "sleepy", listening: "attentive", notifying: "attentive", celebrate: "celebrating",
};

/** What a place asks the avatar to show, for the moments no live turn of the bot says more. */
export function ipeState(state: MascotState | undefined): { activity: Activity; expression?: Expression } {
  return { activity: (state && stateActivity[state]) ?? "idle", expression: state && stateExpression[state] };
}

export function ipeStatus(bot: IpeProfile): Status {
  if (!online && bot.id) return { activity: "offline" };
  let activity: Activity = bot.failed ? "error" : "idle";
  let started: number | undefined;
  for (const task of [bot, ...bot.tasks ?? []]) {
    const turn = task.threadId ? turns.get(task.threadId) : undefined;
    const pending = turn?.requests.size ? [...turn.requests.values()] : [];
    const next = task.activity === "dead" || task.activity === "parked.computer" ? "error"
      : pending.includes("permission") || task.activity === "waiting-on-you" ? "permission"
      : pending.length || task.waitingForTeammates ? "waiting"
      : turn?.activity ?? (task.busy || task.activity === "working" ? "working" : "idle");
    if (priority.indexOf(next) < priority.indexOf(activity)) activity = next;
    if (next === "success" && turn?.started !== undefined) started = Math.max(started ?? 0, turn.started);
  }
  return activity === "success" ? { activity, started } : { activity };
}

export function useIpeStatus(bot: IpeProfile) {
  const snapshot = () => {
    const { activity, started } = ipeStatus(bot);
    return activity + ":" + (started ?? "");
  };
  useSyncExternalStore(notifyChange => {
    const keys = new Set([bot, ...bot.tasks ?? []].map(t => t.threadId).filter((id): id is string => !!id));
    for (const id of keys) {
      if (!listeners.has(id)) listeners.set(id, new Set());
      listeners.get(id)!.add(notifyChange);
    }
    return () => {
      for (const id of keys) {
        listeners.get(id)?.delete(notifyChange);
        if (!listeners.get(id)?.size) listeners.delete(id);
      }
    };
  }, snapshot, snapshot);
  return ipeStatus(bot);
}
