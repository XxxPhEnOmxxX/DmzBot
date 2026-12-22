// The conversation a teammate's consults and notices run in on the receiving bot's light model (ADR 0018): one per
// recipient, sender and audience, born on the light model and never moved off it. A choice that changes the light
// selection closes the live one, so the next consult opens a new one instead of switching models turn to turn.
import type { ModelSelection } from "../../shared/wire.ts";
import type { Store, TaskRecord } from "../store.ts";

type ConsultStore = Pick<Store, "tasks" | "setTaskClosedBy">;

const sameSelection = (a: ModelSelection | undefined, b: ModelSelection): boolean =>
  a?.instanceId === b.instanceId && a.model === b.model && a.effort === b.effort && a.variant === b.variant;

const live = (task: TaskRecord): boolean => task.openedBy?.kind === "consult" && !task.closedBy && task.archivedAt === undefined;

export function closeConsultThread(store: Pick<Store, "setTaskClosedBy">, botId: string, task: TaskRecord, now: number): void {
  const opener = task.openedBy!;
  store.setTaskClosedBy(botId, task.threadId, { botId: opener.botId, name: opener.name, at: now });
}

/** The live consult conversation `senderId` has on `recipientId` in the sender conversation's audience, when it runs on
 * `selection`; undefined to open one. A live one there on another selection is closed. */
export function consultThreadFor(store: ConsultStore, input: { recipientId: string; senderId: string; selection: ModelSelection;
  sameAudience: (task: TaskRecord) => boolean; now: number }): TaskRecord | undefined {
  let found: TaskRecord | undefined;
  for (const task of store.tasks(input.recipientId)) {
    if (!live(task) || task.openedBy!.botId !== input.senderId || !input.sameAudience(task)) continue;
    if (!found && sameSelection(task.modelSelection, input.selection)) found = task;
    else closeConsultThread(store, input.recipientId, task, input.now);
  }
  return found;
}

/** Closes every live consult conversation of `botId`: its light model, its instance or its own choice changed. */
export function closeConsultThreads(store: ConsultStore, botId: string, now: number): void {
  for (const task of store.tasks(botId)) if (live(task)) closeConsultThread(store, botId, task, now);
}
