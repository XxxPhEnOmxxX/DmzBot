// What a refusal for want of a permission leaves behind (ADR 0021, item 4; the refusal itself is internal-turn-gate.ts):
// a line in the conversation, one per permission in a turn; on the Audit page, one per permission and route, counted and
// written when the turn ends; for unattended work, a line in the automation log and one notice to its responsible per run,
// or per demand when the server woke the turn for one: each wake is a turn, and none of them has a run.
// Security invariant: none of it carries a body, a query or words of the conversation, and none of it can undo the refusal.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import type { Permission } from "../../shared/identity/permissions.ts";
import { noticeTool } from "../chat-notices.ts";
import type { AuditEntry } from "../identity/audit.ts";
import type { TurnRefusal } from "../identity/turn-authority.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import type { AutomationAuthority } from "./automation-authority.ts";
import type { RefusedWork } from "./refused-work.ts";
import { writeFileAtomic } from "../atomic.ts";
import { createAutomationLog, wokenKeys, type AutomationLog, type WorkEvent } from "./automation-log.ts";

export interface DeniedTurn { botId: string; threadId: string; generation?: string; actor?: string }
/** Unattended work: the automation and run behind it, when the server still knows them. */
export interface UnattendedRun { subject?: WorkEvent["subject"]; runId?: string }

export interface AgentDenialsDeps {
  botName(botId: string): string | undefined;
  personId(key: string): string | undefined;
  audit(entry: AuditEntry): void;
  notice(threadId: string, botId: string, permission: Permission): void;
  /** Null for a turn a person asked for. */
  unattended(turn: Required<Pick<DeniedTurn, "threadId" | "generation">>): UnattendedRun | null;
  /** What the server woke this turn for; undefined when it woke it for nothing. */
  demandsOf?(turn: DeniedTurn): readonly string[] | undefined;
  /** The work handed on that a turn is of: whoever handed it on hears what it was refused. */
  work?: Pick<RefusedWork, "of" | "note">;
  /** Who answers for the bot: told when the automation behind the work is no longer known. */
  answersFor?(botId: string): string | null;
  tell(person: string, news: { botId: string; count: number; subject?: WorkEvent["subject"]; reason?: string }): void;
  log: AutomationLog;
  /** Where what no turn has ended to say yet is kept, for the next start to say if this server goes first. */
  pendingFile?: string;
  now?(): number;
}

interface Pending {
  botId: string;
  actor?: string;
  run: UnattendedRun | null;
  woken?: readonly string[];
  work?: string;
  lines: Map<string, { permission: Permission; route: string; count: number }>;
}

interface MandateRefused {
  botId: string;
  run: UnattendedRun & { responsible?: string };
  woken?: readonly string[];
  work?: string;
  lines: Map<string, { cls: string; tool: string; count: number }>;
}

const attempt = (what: () => void) => {
  try { what(); } catch (error) { console.error("agent denials: could not record", error); }
};

const runSchema = z.object({ subject: z.object({ kind: z.string(), id: z.string() }).optional(), runId: z.string().optional(), responsible: z.string().optional() });
const keptSchema = z.object({ botId: z.string(), woken: z.array(z.string()).optional(), work: z.string().optional() });
const count = z.number().int().positive();
const pendingSchema = z.object({
  v: z.literal(1),
  turns: z.array(z.tuple([z.string(), keptSchema.extend({ actor: z.string().optional(), run: runSchema.nullable(), lines: z.array(z.tuple([z.string(), z.object({ permission: z.string(), route: z.string(), count })])) })])),
  mandated: z.array(z.tuple([z.string(), keptSchema.extend({ run: runSchema, lines: z.array(z.tuple([z.string(), z.object({ cls: z.string(), tool: z.string(), count })])) })])),
});

export function createAgentDenials(deps: AgentDenialsDeps) {
  const turns = new Map<string, Pending>();
  /** What the mandate refused in each turn (host/mandate.ts, which records the run's line itself). */
  const mandated = new Map<string, MandateRefused>();
  if (deps.pendingFile !== undefined) {
    try {
      const saved = pendingSchema.parse(JSON.parse(readFileSync(deps.pendingFile, "utf8")));
      for (const [key, one] of saved.turns) turns.set(key, { ...one, lines: new Map(one.lines) } as Pending);
      for (const [key, one] of saved.mandated) mandated.set(key, { ...one, lines: new Map(one.lines) } as MandateRefused);
    } catch {
      // none yet, or unreadable: nothing was left to say
    }
  }
  const save = () => {
    const file = deps.pendingFile;
    if (file === undefined) return;
    const plain = <T extends { lines: Map<string, unknown> }>(kept: Map<string, T>) => [...kept].map(([key, one]) => [key, { ...one, lines: [...one.lines] }]);
    attempt(() => writeFileAtomic(file, JSON.stringify({ v: 1, turns: plain(turns), mandated: plain(mandated) }), { mode: 0o600 }));
  };
  /** Once per run, per demand it was woken for or, with neither, per piece of work handed on. */
  const tellOnce = (known: string | undefined, botId: string, count: number, run: UnattendedRun, { woken, work }: Pick<Pending, "woken" | "work"> = {}, reason?: string) => attempt(() => {
    const person = known ?? (run.runId || work ? deps.answersFor?.(botId) : undefined);
    if (!person) return;
    const keys = woken ? wokenKeys(woken, run.subject).map((key) => `refused:${key}`) : run.runId ? [run.runId] : work ? [`work:${work}`] : [];
    if (keys.length === 0 || deps.log.claimAny(keys)) deps.tell(person, { botId, count, ...(run.subject ? { subject: run.subject } : {}), ...(reason ? { reason } : {}) });
  });
  const cameFrom = (turn: DeniedTurn): Pick<Pending, "woken" | "work"> => {
    let woken: readonly string[] | undefined, work: string | undefined;
    attempt(() => { woken = deps.demandsOf?.(turn); });
    attempt(() => { work = deps.work?.of(turn); });
    return { ...(woken ? { woken } : {}), ...(work ? { work } : {}) };
  };
  const settleMandate = (key: string) => {
    const refused = mandated.get(key);
    if (!refused) return;
    mandated.delete(key);
    const { botId, run } = refused;
    let count = 0;
    for (const line of refused.lines.values()) {
      count += line.count;
      attempt(() => deps.audit({
        actor: (run.responsible && deps.personId(run.responsible)) || "system", event: "agents.mandate-refused",
        details: { bot: botId, botName: deps.botName(botId) ?? "", class: line.cls, tool: line.tool, count: line.count },
      }));
    }
    tellOnce(run.responsible, botId, count, run, refused);
  };
  const keyOf = (threadId: string, generation = "") => `${threadId}\n${generation}`;
  const settle = (key: string) => {
    const pending = turns.get(key);
    if (!pending) return;
    turns.delete(key);
    const { botId, actor, run } = pending;
    const botName = deps.botName(botId) ?? "";
    let count = 0;
    for (const line of pending.lines.values()) {
      count += line.count;
      attempt(() => deps.audit({
        actor: (actor && deps.personId(actor)) || "system", event: "agents.denied",
        details: { bot: botId, botName, permission: line.permission, route: line.route, count: line.count },
      }));
    }
    if (run) tellOnce(actor, botId, count, run, pending);
  };
  return {
    deny(turn: DeniedTurn, permission: Permission, reason: TurnRefusal["reason"], route: string): void {
      attempt(() => { deps.work?.note(turn, permission); });
      const key = keyOf(turn.threadId, turn.generation);
      let pending = turns.get(key);
      if (!pending) {
        let run: UnattendedRun | null = null;
        attempt(() => { run = deps.unattended({ threadId: turn.threadId, generation: turn.generation ?? "" }); });
        pending = { botId: turn.botId, ...(turn.actor ? { actor: turn.actor } : {}), run, ...cameFrom(turn), lines: new Map() };
        turns.set(key, pending);
      }
      if (![...pending.lines.values()].some((line) => line.permission === permission)) attempt(() => deps.notice(turn.threadId, turn.botId, permission));
      const id = `${permission}\n${route}`, line = pending.lines.get(id);
      pending.lines.set(id, { permission, route, count: (line?.count ?? 0) + 1 });
      save();
      const run = pending.run;
      if (run?.subject && run.runId) {
        attempt(() => deps.log.record({
          at: deps.now?.() ?? Date.now(), type: "mandate-refused", subject: run.subject!, runId: run.runId, threadId: turn.threadId, tool: route,
          ...(turn.actor ? { responsible: turn.actor } : {}), reason: reason === "owner-lacks" || reason === "owner-inactive" ? reason : "responsible-lacks",
          needsAttention: true,
        }));
      }
    },
    /** A gate refused unattended work: its line, with the reason's code, and one notice to the responsible per run. */
    gate(turn: DeniedTurn, tool: string, reason: string): void {
      let run: UnattendedRun | null = null;
      attempt(() => { run = deps.unattended({ threadId: turn.threadId, generation: turn.generation ?? "" }); });
      const { subject, runId } = (run ?? {}) as UnattendedRun;
      if (!subject || !runId) return;
      attempt(() => deps.log.record({
        at: deps.now?.() ?? Date.now(), type: "gate-refused", subject, runId, threadId: turn.threadId, tool,
        ...(turn.actor ? { responsible: turn.actor } : {}), reason, needsAttention: true,
      }));
      // An internal address has no Audit line, so its notice says what happened itself.
      if (turn.actor) tellOnce(turn.actor, turn.botId, 1, { subject, runId }, undefined, reason === "internal-address" ? reason : undefined);
    },
    refused(turn: DeniedTurn, run: UnattendedRun & { responsible?: string }, cls: string, tool: string): void {
      const key = keyOf(turn.threadId, turn.generation);
      const refused = mandated.get(key) ?? { botId: turn.botId, run, ...cameFrom(turn), lines: new Map() };
      mandated.set(key, refused);
      const id = `${cls}\n${tool}`, line = refused.lines.get(id);
      refused.lines.set(id, { cls, tool, count: (line?.count ?? 0) + 1 });
      save();
    },
    flush(turn: { threadId: string; generation: string }): void {
      const key = keyOf(turn.threadId, turn.generation);
      if (!turns.has(key) && !mandated.has(key)) return;
      settle(key);
      settleMandate(key);
      save();
    },
    /** As the server stops and, for what was left by one that went before its turns ended, as it starts. */
    flushAll(): void {
      if (!turns.size && !mandated.size) return;
      for (const key of turns.keys()) settle(key);
      for (const key of mandated.keys()) settleMandate(key);
      save();
    },
  };
}

export type AgentDenials = ReturnType<typeof createAgentDenials>;

export const AUTOMATION_LOG_FILE = "automation-log.json";
export const PENDING_DENIALS_FILE = "agent-denials.json";

export interface AgentDenialsHostDeps {
  dataDir: string;
  store: Pick<Store, "bot" | "groupByThread" | "appendMessage">;
  people: { byKey(key: string): { id: string } | null };
  audit(entry: AuditEntry): void;
  authority(): Pick<AutomationAuthority, "item" | "subjectOfRun"> | undefined;
  turns: { byAutomation(threadId: string, generation: string): boolean };
  /** The run the conversation's turn was started by, when it was started by one. */
  runOf(threadId: string, generation: string): string | undefined;
  demandsOf?: AgentDenialsDeps["demandsOf"];
  work?: AgentDenialsDeps["work"];
  answersFor?: AgentDenialsDeps["answersFor"];
  inbox(): { deliver(to: string, delivery: { kind: "message"; from: { name: string; botId?: string }; text: string; title: string; notify: "incident" }): unknown };
  language(person: string): string | undefined;
}

export type AgentDenialsHost = AgentDenials & {
  /** The one automation log of this server. */
  log: AutomationLog;
  /** Tells the responsible, once per run, that an action waits for their answer. */
  waiting(person: string, news: { botId: string; subject: WorkEvent["subject"]; runId?: string }): void;
  /** Tells the responsible their automation could not ask another agent; the mandate asks once per run and reason. */
  peerRefused(person: string, news: { botId: string; subject: WorkEvent["subject"]; peer: string }): void;
  /** Tells whoever answers for a bot, once per demand, that it was woken for one nobody is behind. */
  alone(person: string, news: { botId: string; demand: string }): void;
};

export function createAgentDenialsHost(deps: AgentDenialsHostDeps): AgentDenialsHost {
  const log = createAutomationLog({ file: join(deps.dataDir, AUTOMATION_LOG_FILE) });
  const send = (person: string, botId: string, titleKey: "server.automations.refusedTitle" | "server.automations.waitingTitle", textKey: "server.automations.refusedNotice" | "server.automations.waitingNotice" | "server.demands.aloneNotice" | "server.automations.peerNotice" | "server.automations.internalAddressNotice", values: { name: string; count?: number; peer?: string }) => {
    const language = deps.language(person);
    deps.inbox().deliver(person, { kind: "message", from: { name: "DmzBot", botId }, notify: "incident", title: serverLine(language, titleKey), text: serverLine(language, textKey, values) });
  };
  const nameOf = (botId: string, subject?: WorkEvent["subject"]) => (subject && deps.authority()?.item(subject.id)?.name) || deps.store.bot(botId)?.name || "";
  const denials = createAgentDenials({
    log, pendingFile: join(deps.dataDir, PENDING_DENIALS_FILE),
    botName: (id) => deps.store.bot(id)?.name,
    personId: (key) => deps.people.byKey(key)?.id,
    audit: (entry) => deps.audit(entry),
    notice: (threadId, botId, permission) => {
      const bot: BotRecord | undefined = deps.store.bot(botId) ?? undefined;
      const from: Message["from"] = bot && deps.store.groupByThread(threadId) ? { botId, name: bot.name, color: bot.color } : undefined;
      deps.store.appendMessage(threadId, { role: "bot", kind: "activity", ...(from ? { from } : {}), tool: noticeTool("chat.notice.agentPermission", { permission }, { ok: false }) });
    },
    unattended: ({ threadId, generation }) => {
      if (!deps.turns.byAutomation(threadId, generation)) return null;
      const runId = deps.runOf(threadId, generation);
      const subject = runId ? deps.authority()?.subjectOfRun(runId) : undefined;
      return { ...(runId ? { runId } : {}), ...(subject ? { subject } : {}) };
    },
    ...(deps.demandsOf ? { demandsOf: deps.demandsOf } : {}), ...(deps.work ? { work: deps.work } : {}), ...(deps.answersFor ? { answersFor: deps.answersFor } : {}),
    tell: (person, { botId, count, subject, reason }) => send(person, botId, "server.automations.refusedTitle", reason === "internal-address" ? "server.automations.internalAddressNotice" : "server.automations.refusedNotice", { name: nameOf(botId, subject), count }),
  });
  return {
    ...denials,
    log,
    peerRefused(person, { botId, subject, peer }) {
      attempt(() => send(person, botId, "server.automations.refusedTitle", "server.automations.peerNotice", { name: nameOf(botId, subject), peer }));
    },
    alone(person, { botId, demand }) {
      attempt(() => { if (log.claimNotice(`demand:${demand}`)) send(person, botId, "server.automations.refusedTitle", "server.demands.aloneNotice", { name: nameOf(botId) }); });
    },
    waiting(person, { botId, subject, runId }) {
      attempt(() => {
        if (!runId || log.claimNotice(`wait:${runId}`)) send(person, botId, "server.automations.waitingTitle", "server.automations.waitingNotice", { name: nameOf(botId, subject) });
      });
    },
  };
}
