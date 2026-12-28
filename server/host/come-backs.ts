// What a bot asked to be woken for, on the one clock of the demands (ADR 0036): a check_back is the next check of what its
// turn was asked, and a wait_until wakes that when it ends. A second one in the same turn is a demand of its own. The
// conversation keeps its quiet line with Cancel, which is also what is known of a check-back after a restart. With the
// single line off, or for what check-backs.json still holds, everything is as host/check-backs.ts has it.
import type { CheckBackLine } from "../../shared/check-back.ts";
import { DEMAND_LIMITS, isClosed, isFollowed, type Demand, type DemandActor } from "../../shared/demands.ts";
import type { DemandCommands } from "../demands/commands.ts";
import type { DemandLifecycle } from "../demands/lifecycle.ts";
import type { DemandAsker } from "../demands/view.ts";
import { prepared } from "../message-db.ts";
import type { Message, Store } from "../store.ts";
import { WAIT_CHAIN_MAX, type WaitRecord } from "../waits.ts";
import { personWroteSince, writeCheckBackLine } from "./check-back-host.ts";
import { type CheckBackRecord, type CheckBacks, type CreateResult, limitRefusal, type NewCheckBack } from "./check-backs.ts";
import { clip } from "./text-clip.ts";

/** What a note and its condition, or a wait's label and follow-up, may take: the rest of what a demand keeps is for how it is said. */
export const NEED_ROOM = DEMAND_LIMITS.need - 70;
/** The wait tells of its own end first. */
const AFTER_WAIT_MS = 60 * 60_000;

export interface ComeBackTurn { who: DemandAsker; runDemand: DemandCommands["runDemand"] }

export interface ComeBacksDeps {
  old: Pick<CheckBacks, "create" | "list" | "get" | "cancel" | "threads">;
  /** Undefined with the single line off. */
  life(): DemandLifecycle | undefined;
  waits(): readonly WaitRecord[];
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
  now(): number;
  zone(): string;
  language(thread: string): string | undefined;
  /** The demand of a check-back whose line still waits in this conversation. */
  pendingLine(thread: string, demand: string): string | null;
}

/** Asked of the saved rows, by their index: loading each conversation for it would hold them all. */
export function pendingCheckBack(thread: string, demand: string): string | null {
  const row = prepared("SELECT json_extract(json, '$.checkBack.id') AS id FROM messages WHERE thread_id = ? AND kind = 'activity' AND json_extract(json, '$.checkBack.id') = ? AND json_extract(json, '$.checkBack.status') = 'pending' LIMIT 1").get(thread, demand) as { id: string } | undefined;
  return row?.id ?? null;
}

export function createComeBacks(deps: ComeBacksDeps) {
  const { old, store, life, now } = deps;
  /** The conversation of each check-back that waits, by its demand. */
  const pending = new Map<string, { bot: string; thread: string }>();

  const lineIn = (thread: string, demand: string): Message | undefined => store.messagesFor(thread).findLast(({ checkBack }) => checkBack?.id === demand && checkBack.status === "pending");
  function draw(thread: string, line: CheckBackLine, message?: string): void {
    try { writeCheckBackLine(store, { threadId: thread, dueAt: line.dueAt, zone: deps.zone() } as CheckBackRecord, line, message, deps.language(thread)); }
    catch (error) { console.error(`check-back ${line.id}: could not draw its line (${error instanceof Error ? error.name : "error"})`); }
  }
  function redraw(demand: string, thread: string, patch: Partial<CheckBackLine>): void {
    const row = lineIn(thread, demand);
    if (row) draw(thread, { ...row.checkBack!, ...patch }, row.id);
  }

  /** How many times it came back here one after another since a person last wrote. */
  const inARow = (thread: string): number => {
    const rows = store.messagesFor(thread), back = rows.filter(({ checkBack, wait }) => checkBack?.status === "started" || wait?.status === "fired");
    return back.filter(({ at, checkBack }) => !personWroteSince(store, thread, checkBack?.startedAt ?? at)).length;
  };
  const waitsFor = (demand: string): boolean => pending.has(demand) || deps.waits().some((wait) => wait.demand === demand && !wait.ending);

  /** What the turn was asked, or a demand of its own when that waits for something already. */
  function hold({ who, runDemand }: ComeBackTurn, title: string, set: { need: string; checkAt: number; owes?: "outside" }): Demand | string {
    const { demands, demandsOfTurn } = life()!;
    const open = demandsOfTurn(who.thread!).flatMap((id) => { const one = demands.get(id); return one && !isClosed(one.status) ? [one] : []; }), [asked] = open;
    const free = open.length === 1 && asked!.status === "active" && asked!.owner === who.self && !asked!.raised && !waitsFor(asked!.id);
    const done = runDemand(who, free ? { do: "update", id: asked!.id, ...set } : { do: "create", title: clip(title, DEMAND_LIMITS.title), ...set });
    return done.ok ? done.demand : "This could not be kept open. Say where it stands and end your turn.";
  }

  const recordOf = (demand: Demand, at: { bot: string; thread: string }): CheckBackRecord => ({
    id: demand.id, botId: at.bot, threadId: at.thread, note: lineIn(at.thread, demand.id)?.checkBack?.note ?? demand.need, dueAt: demand.nextCheckAt ?? 0,
    createdAt: demand.createdAt, zone: deps.zone(), origin: { kind: "user", request: demand.title },
  });
  function waiting(match: (at: { bot: string; thread: string }) => boolean): CheckBackRecord[] {
    const demands = life()?.demands;
    return demands ? [...pending].flatMap(([id, at]) => { const demand = match(at) ? demands.get(id) : undefined; return demand && !isClosed(demand.status) ? [recordOf(demand, at)] : []; }) : [];
  }

  function create(turn: ComeBackTurn, input: NewCheckBack): CreateResult {
    settle();
    const mine = { here: list(input.botId, input.threadId).length, all: old.threads(input.botId).length + waiting(({ bot }) => bot === input.botId).length };
    const need = input.condition ? `${input.note} (only if this holds then: ${input.condition})` : input.note;
    const refused = limitRefusal(input.dueAt - now(), inARow(input.threadId), mine.here, mine.all)
      ?? (input.note.length + (input.condition?.length ?? 0) > NEED_ROOM ? `The note and its condition together may take ${NEED_ROOM} characters. Say it shorter: you will have this conversation then.` : null);
    if (refused) return { ok: false, error: refused };
    const made = hold(turn, input.note, { need, checkAt: input.dueAt });
    if (typeof made === "string") return { ok: false, error: made };
    pending.set(made.id, { bot: input.botId, thread: input.threadId });
    draw(input.threadId, { id: made.id, dueAt: input.dueAt, status: "pending", note: input.note });
    return { ok: true, record: { ...input, id: made.id, createdAt: now() } };
  }

  function list(bot: string, thread: string): CheckBackRecord[] {
    return [...old.list(bot, thread), ...waiting((at) => at.bot === bot && at.thread === thread)].sort((a, b) => a.dueAt - b.dueAt);
  }

  /** Whoever asks was already told whether they may (routes/check-backs.ts). `by`: the person, null when this
   * server knows none; without it, the bot itself. */
  function cancel(id: string, by?: string | null): CheckBackRecord | null {
    const at = pending.get(id), demand = life()?.demands.get(id);
    if (!at || !demand) return old.cancel(id);
    settle();
    if (!pending.has(id)) return null;
    const record = recordOf(demand, at);
    end(demand, by === undefined ? { kind: "bot", ref: at.bot } : by === null ? { kind: "server" } : { kind: "person", ref: by });
    settle();
    return record;
  }
  function end(demand: Demand, by: DemandActor): void { life()!.write.change(demand, { status: "cancelled", reason: null, nextCheckAt: null }, "cancelled", by); }

  /** Each line says what became of its demand, whoever changed it. */
  function settle(): void {
    const demands = life()?.demands;
    if (!demands) return;
    for (const [id, { thread }] of pending) {
      const demand = demands.get(id);
      if (!demand) { pending.delete(id); continue; }
      const row = lineIn(thread, id), woken = row && demands.events(id).findLast(({ kind, at }) => kind === "woken" && at >= row.at);
      if (row && !woken && !isClosed(demand.status)) {
        if (demand.nextCheckAt !== null && demand.nextCheckAt > now() && demand.nextCheckAt !== row.checkBack!.dueAt) redraw(id, thread, { dueAt: demand.nextCheckAt });
        continue;
      }
      pending.delete(id);
      redraw(id, thread, woken ? { status: "started", startedAt: woken.at } : { status: "cancelled" });
    }
  }

  return {
    deps,
    settle,
    /** Before the first turn: the lines that still wait. */
    start(): void {
      const demands = life()?.demands;
      for (const demand of demands?.list({ open: true }) ?? []) {
        if (demand.owner === null || demand.nextCheckAt === null) continue;
        const thread = demands!.threadsOf(demand.id).find((one) => deps.pendingLine(one, demand.id) === demand.id);
        if (thread !== undefined) pending.set(demand.id, { bot: demand.owner, thread });
      }
      settle();
    },
    /** For the line's own Cancel, and for what keeps a conversation from being put away. */
    checkBacks: {
      get: (id: string): CheckBackRecord | null => { const at = pending.get(id), demand = at && life()?.demands.get(id); return demand ? { ...recordOf(demand, at!), lineMessageId: lineIn(at!.thread, id)?.id } : old.get(id); },
      cancel,
      threads: (bot: string): string[] => [...old.threads(bot), ...waiting((at) => at.bot === bot).map(({ threadId }) => threadId)],
    },
    /** What the tool sets, lists and cancels in this turn. Null: it is of nobody's line, or the single line is off. */
    forTurn: (turn: ComeBackTurn | null): Pick<CheckBacks, "create" | "list" | "cancel"> => (turn && life() ? { create: (input) => create(turn, input), list, cancel: (id) => cancel(id) } : old),
    /** What a wait of this turn keeps open. Null: it goes the way it went. */
    waits(turn: ComeBackTurn | null): { refusal(label: string, followUp: string): string | null; hold(wait: Pick<WaitRecord, "label" | "followUp" | "expiresAt">): string } | null {
      if (!turn || !life()) return null;
      return {
        refusal: (label, followUp) => (inARow(turn.who.thread!) >= WAIT_CHAIN_MAX ? `That would be more than ${WAIT_CHAIN_MAX} waits in a row here with nobody writing, the most there may be. Say where it stands and end your turn; if this needs to keep repeating, make a routine with trigger.`
          : label.length + followUp.length > NEED_ROOM ? `label and follow_up together may take ${NEED_ROOM} characters. Say it shorter: you will have this conversation then.` : null),
        hold({ label, followUp, expiresAt }) {
          const made = hold(turn, label, { owes: "outside", need: `${label}, then: ${followUp ?? ""}`, checkAt: expiresAt + AFTER_WAIT_MS });
          if (typeof made === "string") throw new Error("the wait's demand was not kept");
          return made.id;
        },
      };
    },
    /** It left the list; one that came has woken its demand already. */
    waitEnded(wait: WaitRecord): void { if (wait.ending?.status !== "fired") this.waitOver(wait); },
    /** The wait came, ran out or was cancelled. False: nothing here goes on with it. */
    waitOver({ demand: id, label, followUp = "", ending }: WaitRecord): boolean {
      const demand = id === undefined ? undefined : life()?.demands.get(id);
      if (id === undefined || !life()) return false;
      if (!demand || !isFollowed(demand.status)) return true;
      if (!ending) { end(demand, { kind: "server" }); return true; }
      const need = ending.status === "fired" ? `it happened: ${label}. Now: ${followUp}` : `it did not happen in time: ${label}. It was for: ${followUp}`;
      life()!.write.change(demand, { status: "active", owes: "bot", reason: null, need: clip(need, DEMAND_LIMITS.need), nextCheckAt: now() }, "updated", { kind: "server" }, "dependency");
      return true;
    },
  };
}

export type ComeBacks = ReturnType<typeof createComeBacks>;
