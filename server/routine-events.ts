// Outside events (webhook deliveries, connected-app events, a wait's follow-up) in the routine queue: each becomes a run,
// or joins one of its trigger that has not started, and a retry of the same event is answered with the run it already has.
import { randomUUID } from "node:crypto";

import { EVENT_RETRY_WINDOW_MS, MAX_EVENT_RECEIPTS, type EventRunReceipt } from "./routine-event-receipts.ts";
import { runRef } from "./routine-lanes.ts";
import { RoutineSources } from "./routine-sources.ts";
import { cloneRun } from "./routine-list.ts";
import type { RoutineManagerOptions, RoutineRun, RoutineRunOn } from "./routines.ts";

export type EventRunInput = {
  webhookId: string; webhookName: string; botId: string; runOn: RoutineRunOn; deliveryId: string; receivedAt: number;
  eventSource?: "app" | "wait"; waitSetBy?: "owner" | "person"; sameConversation?: boolean; byPerson?: boolean;
  /** Where the run reports, instead of the event's own results chat. */
  resultsThreadId?: string; createdBy?: string;
  /** What the outside event carried; only the declared phone of it is kept. */ data?: unknown;
  /** Opaque id: this trigger's runs with the same subject take turns, in order. */
  subjectRef?: string; /** Its place in the wait (waiting-order.ts). */ urgent?: boolean; dueAt?: number;
} & ({ prompt: string; batchRef?: undefined } | { /** Opaque id of the events it carries: its text is `batchPrompt`, built when it starts. */ batchRef: string; prompt?: undefined });

interface EventQueue { runs: RoutineRun[]; receipts: EventRunReceipt[] }

/** What the queue lends: its live lists (never copies), and how it saves, tells and starts its runs. */
export interface EventQueueHost {
  held(): EventQueue;
  hold(queue: EventQueue): void;
  now(): number;
  options(): Pick<RoutineManagerOptions, "botState" | "eventResultsThread" | "authority" | "sourceField">;
  assertWritable(): void;
  save(): void;
  saveLater(): void;
  emitRun(run: RoutineRun): void;
  tick(): void;
}

export class RoutineEvents {
  private readonly host: EventQueueHost;
  readonly sources = new RoutineSources();

  constructor(host: EventQueueHost) { this.host = host; }

  receipt(webhookId: string, deliveryId: string): { id: string } | null {
    const receipt = this.host.held().receipts.find((candidate) =>
      candidate.webhookId === webhookId && candidate.deliveryId === deliveryId &&
      candidate.acceptedAt >= this.host.now() - EVENT_RETRY_WINDOW_MS);
    if (receipt) return { id: receipt.runId };
    const active = this.host.held().runs.find((run) => run.webhookId === webhookId && run.deliveryId === deliveryId &&
      ["queued", "running", "waiting"].includes(run.status));
    return active ? { id: active.id } : null;
  }

  enqueue(input: EventRunInput): { id: string } {
    this.host.assertWritable();
    const existing = this.receipt(input.webhookId, input.deliveryId);
    if (existing) return existing;
    if (this.host.options().botState(input.botId) === "missing") {
      throw Object.assign(new Error("The assigned bot no longer exists"), { status: 410 });
    }
    if ([input.subjectRef, input.batchRef].some((ref) => ref !== undefined && runRef(ref) === undefined)) throw new Error("That is not a valid run reference");
    const run: RoutineRun = {
      id: randomUUID(), routineId: input.webhookId, ...(input.createdBy ? { createdBy: input.createdBy } : {}), ...this.marked(input.webhookId), routineName: input.webhookName, ...(input.batchRef === undefined ? { prompt: input.prompt } : { batchRef: input.batchRef }), ...(input.subjectRef === undefined ? {} : { subjectRef: input.subjectRef }), target: "bot",
      botId: input.botId, runOn: input.runOn, scheduledFor: input.receivedAt, status: "queued", manual: false,
      triggerSource: "webhook", webhookId: input.webhookId, deliveryId: input.deliveryId, attachments: [], createdAt: this.host.now(),
      resultsThreadId: input.resultsThreadId ?? (input.batchRef === undefined ? this.host.options().eventResultsThread?.(input) : undefined), ...(input.eventSource ? { eventSource: input.eventSource } : {}), ...(input.eventSource === "wait" && input.waitSetBy ? { waitSetBy: input.waitSetBy } : {}), ...(input.sameConversation ? { sameConversation: true } : {}), ...(input.byPerson ? { byPerson: true } : {}), ...(input.urgent ? { urgent: true } : {}), ...(input.dueAt === undefined ? {} : { dueAt: input.dueAt }),
    };
    this.commit(run, input.deliveryId, () => { this.host.held().runs.push(run); this.keep(run.id, input.webhookId, input.data); });
    return cloneRun(run);
  }

  /** Adds an outside event to its trigger's run that has not started yet, so a burst becomes one run. Null when there
   *  is no such run with the same conversation setting, or `merge` declines (the run is full). */
  merge(webhookId: string, deliveryId: string, sameConversation: boolean, merge: (prompt: string) => string | null, resultsThreadId?: string, data?: unknown): { id: string } | null {
    this.host.assertWritable();
    const existing = this.receipt(webhookId, deliveryId);
    if (existing) return existing;
    const run = this.host.held().runs.findLast((candidate) => candidate.webhookId === webhookId && candidate.status === "queued" && !candidate.threadId && (candidate.sameConversation === true) === sameConversation && (!resultsThreadId || candidate.resultsThreadId === resultsThreadId));
    const merged = run?.prompt === undefined ? null : merge(run.prompt);
    if (!run || merged === null) return null;
    const before = run.prompt, marked = run.unconfirmed;
    let drop = () => {};
    this.commit(run, deliveryId, () => { Object.assign(run, { prompt: merged }, this.marked(webhookId)); drop = this.keep(run.id, webhookId, data); }, () => { run.prompt = before; if (!marked) delete run.unconfirmed; drop(); });
    return { id: run.id };
  }

  private keep(run: string, automation: string, data: unknown): () => void { return this.sources.add(run, this.host.options().sourceField?.(automation), data); }

  private marked(id: string): { unconfirmed?: true } { return this.host.options().authority?.unconfirmed(id) ? { unconfirmed: true } : {}; }

  private commit(run: RoutineRun, deliveryId: string, apply: () => void, revert?: () => void): void {
    const { runs, receipts: previousReceipts } = this.host.held();
    const receipts = previousReceipts.filter((receipt) => receipt.acceptedAt >= this.host.now() - EVENT_RETRY_WINDOW_MS);
    // Never evict a promised retry identity to admit fresh work.
    if (receipts.length >= MAX_EVENT_RECEIPTS) throw Object.assign(new Error("Webhook retry history is full; try again later"), { status: 429 });
    receipts.push({ webhookId: run.webhookId!, deliveryId, runId: run.id, acceptedAt: this.host.now() });
    const previousRuns = runs.slice();
    apply();
    this.host.hold({ runs, receipts });
    try { this.host.save(); }
    catch (error) {
      // Keep the live run objects tick() may be awaiting, not cloned snapshots.
      this.host.hold({ runs: previousRuns, receipts: previousReceipts });
      revert?.();
      throw error;
    }
    this.host.emitRun(run);
    queueMicrotask(() => this.host.tick());
  }

  activeCount(webhookId: string): number {
    return this.host.held().runs.filter(
      (run) => run.webhookId === webhookId && ["queued", "running", "waiting"].includes(run.status),
    ).length;
  }

  cancelQueued(webhookId: string, message: string): void {
    let changed = false;
    for (const run of this.host.held().runs) {
      if (run.webhookId !== webhookId || run.status !== "queued") continue;
      run.status = "cancelled";
      run.attention = undefined;
      run.finishedAt = this.host.now();
      run.error = message.slice(0, 500);
      this.host.emitRun(run);
      changed = true;
    }
    if (changed) this.host.saveLater();
  }
}
