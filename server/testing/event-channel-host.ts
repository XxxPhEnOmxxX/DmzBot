// What the server lends the entry channels, faked: a queue that keeps its runs, conversations of two fields, and an
// author nobody stops.
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import type { NeedState } from "../host/event-channel-readiness.ts";
import type { EventChannelHostDeps } from "../host/event-channel-host.ts";
import type { EventRunInput } from "../routine-events.ts";
import type { RoutineRun } from "../routines.ts";
import type { TaskRecord } from "../store.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";

type Lent = Pick<EventChannelHostDeps, "lines" | "store" | "runs" | "check" | "authority" | "conversation" | "need" | "members" | "units" | "respondsFor" | "botState" | "tell" | "busy" | "spent" | "waits" | "singleLine" | "stopTurn" | "deleteTasks" | "tools" | "mcp" | "parked">;
type FakeRun = EventRunInput & { id: string; status: RoutineRun["status"] };

export function fakeChannelHost(botIds: readonly string[]) {
  const tasks = new Map(botIds.map((id) => [id, [] as TaskRecord[]])), listeners: ((change: { type: string; threadId?: string }) => void)[] = [];
  const seen = { runs: [] as FakeRun[], news: [] as unknown[], need: "allowed" as NeedState, busy: new Set<string>(), asked: [] as { id: string; botId: string }[], spent: new Set<string>(), items: (): unknown => [], tool: "allowed" as NeedState, taken: [] as unknown[] };
  const no = () => Promise.reject(new Error("not lent"));
  const store = {
    bot: (id: string) => (tasks.has(id) ? { id, name: id } : null),
    tasks: (id: string) => tasks.get(id) ?? [],
    botByThread: (thread: string) => { const id = [...tasks].find(([, list]) => list.some(({ threadId }) => threadId === thread))?.[0]; return id === undefined ? undefined : { id, name: id }; },
    taskByThread: (id: string, thread: string) => tasks.get(id)?.find(({ threadId }) => threadId === thread),
    setTaskClosedBy: (id: string, thread: string, closedBy: TaskRecord["closedBy"]) => Object.assign(store.taskByThread(id, thread)!, { closedBy }),
    createTask(id: string, title: string, ...rest: unknown[]) {
      const task = { threadId: `${id}-${tasks.get(id)!.length + 1}`, title, creationKey: rest.at(-1) } as unknown as TaskRecord;
      tasks.get(id)!.push(task);
      return task;
    },
    messagesFor: () => [], activePath: () => [], appendMessage: () => ({ id: "m1" }), patchMessage: () => undefined,
    onChange(listener: typeof listeners[number]) { listeners.push(listener); return () => { listeners.splice(listeners.indexOf(listener), 1); }; },
  };
  const deps = {
    store, lines: testLines(),
    runs: {
      enqueueWebhook(input: EventRunInput) { const run = { ...input, id: `run-${seen.runs.length + 1}`, status: "queued" as const }; seen.runs.push(run); return { id: run.id }; },
      cancelRun: async (id: string) => { const run = seen.runs.find((one) => one.id === id); if (run) run.status = "cancelled"; seen.busy.clear(); },
      runById: (id: string) => seen.runs.find((one) => one.id === id),
    },
    /** A connected app that answers `seen.items()`. */
    tools: (who: { id: string; botId: string }) => { seen.asked.push(who); return { app: async () => ({ data: seen.items() }), shell: no, browser: no, fetch: no }; },
    mcp: {
      state: () => seen.tool, starts: () => false, taken: (...what: unknown[]) => { seen.taken.push(what); },
      ask: async (id: string, botId: string) => { seen.asked.push({ id, botId }); return { data: seen.items() }; },
    },
    check: () => undefined, authority: { editing: () => ({}), claim: () => {} }, conversation: () => ({ messages: [], said: () => false }), need: () => seen.need, tell: (news: unknown) => { seen.news.push(news); },
    parked: () => false, spent: (id: string) => seen.spent.has(id), waits: () => false, singleLine: () => false, stopTurn: async () => undefined,
    units: () => new Map(), respondsFor: () => false, members: (filling: SlotFilling) => ("bots" in filling ? filling.bots : []), botState: () => "ready",
    busy: (_bot: string, thread: string) => seen.busy.has(thread),
    deleteTasks(id: string, threads: readonly string[]) {
      tasks.set(id, tasks.get(id)!.filter(({ threadId }) => !threads.includes(threadId)));
      for (const threadId of threads) for (const listener of listeners) listener({ type: "thread.deleted", threadId });
    },
  } as unknown as Lent;
  return { deps, seen, threads: (id: string) => store.tasks(id).map(({ threadId }) => threadId), store };
}
