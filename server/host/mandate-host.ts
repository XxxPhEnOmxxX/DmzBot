// The mandate (host/mandate.ts) over this server's records. Gates (2026-12-13-13) and the screens (F3, F4) take the one
// instance made here.
import { join } from "node:path";

import { botOwner } from "../../shared/bot-owner.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { sendsWithoutAsking } from "../outbound-hold.ts";
import { isPersonKey } from "../../shared/bot-access.ts";
import type { RoutineRun, Routine } from "../routines.ts";
import type { BotRecord, Store } from "../store.ts";
import type { AgentDenialsHost } from "./agent-denials.ts";
import type { AutomationAuthority } from "./automation-authority.ts";
import { createMandate, type MandateDeps } from "./mandate.ts";
import { botUsedOnlyBy } from "./server-connections.ts";

export const MANDATES_FILE = "mandates.json";
export const MANDATE_PENDING_FILE = "mandate-pending.json";

export interface MandateHostDeps {
  dataDir: string;
  store: {
    bot(id: string): BotRecord | null | undefined;
    botByThread: Store["botByThread"];
    taskByThread: Store["taskByThread"];
    bots(): readonly BotRecord[];
    inRoom(botId: string): boolean;
  };
  people: { permissionsOf(key: string): ReadonlySet<Permission> | null; byKey(key: string): { id: string } | null };
  authority: Pick<AutomationAuthority, "item" | "subjectOf" | "blocked" | "onRemoved">;
  turns: MandateDeps["turns"];
  runOf(threadId: string, generation: string): string | undefined;
  run(runId: string): Pick<RoutineRun, "waitSetBy" | "target" | "botId" | "threadId"> | undefined;
  routine(id: string): Pick<Routine, "access"> | undefined;
  standing?: MandateDeps["standing"];
  peersOf?: MandateDeps["peersOf"];
  takesTemplates?: MandateDeps["takesTemplates"];
  externalAgentOf?: MandateDeps["externalAgentOf"];
  denials: Pick<AgentDenialsHost, "log" | "refused" | "waiting" | "peerRefused">;
  /** Told of each refusal, so the turn's result says the step did not run (waiting-on-person.ts). */
  notRun?(threadId: string, tool: string, command: string | undefined): void;
  /** Told of each action refused, by its tool (refused-work.ts). */
  workRefused?(turn: { botId: string; threadId: string; generation: string }, tool: string): void;
  audit(entry: AuditEntry): void;
}

export function createMandateHost(deps: MandateHostDeps) {
  const usedOnlyBy = botUsedOnlyBy({ bots: () => deps.store.bots(), inRoom: (botId) => deps.store.inRoom(botId) });
  const mandates = createMandate({
    file: join(deps.dataDir, MANDATES_FILE),
    pendingFile: join(deps.dataDir, MANDATE_PENDING_FILE),
    log: deps.denials.log,
    standing: deps.standing,
    peersOf: deps.peersOf,
    takesTemplates: deps.takesTemplates,
    externalAgentOf: deps.externalAgentOf,
    botName: (id) => deps.store.bot(id)?.name,
    authority: deps.authority,
    turns: deps.turns,
    runOf: deps.runOf,
    waitSetByPerson: (runId) => deps.run(runId)?.waitSetBy !== undefined,
    // Every Bot API conversation, also one whose key acts as the owner: the Bot API has no mandate (ADR 0021, 7.4).
    botApiThread: (threadId) => {
      const bot = deps.store.botByThread(threadId);
      return Boolean(bot && deps.store.taskByThread(bot.id, threadId)?.botApi);
    },
    permissionsOf: (key) => deps.people.permissionsOf(key),
    ownerOf: (botId) => {
      const bot = deps.store.bot(botId);
      return bot ? botOwner(bot) : null;
    },
    ownAgent: (person, botId) => {
      const marked = deps.store.bot(botId)?.defaultBot?.person;
      return marked !== undefined && isPersonKey(marked) && marked === person && usedOnlyBy(person, botId);
    },
    botAsksBeforeSending: (botId) => !sendsWithoutAsking(deps.store.bot(botId)?.outbound, true, false),
    confined: (id) => deps.routine(id)?.access === "read-and-draft",
    resumable: (runId, botId, threadId) => {
      // A room goal is run by its orchestrator: there is no turn of ours to go on.
      const run = deps.run(runId);
      return run?.target === "bot" && run.botId === botId && run.threadId === threadId;
    },
    refused: (turn, run, cls, tool) => {
      const command = (turn.args as { command?: unknown } | undefined)?.command;
      deps.notRun?.(turn.threadId, tool, typeof command === "string" ? command : undefined);
      deps.denials.refused(turn, run, cls, tool);
    },
    waiting: (person, news) => deps.denials.waiting(person, news),
    peerRefused: (person, news) => deps.denials.peerRefused(person, news),
    personId: (key) => deps.people.byKey(key)?.id,
    audit: deps.audit,
  });
  deps.authority.onRemoved((id) => mandates.forget(id));
  return {
    ...mandates,
    ask(action: Parameters<typeof mandates.ask>[0]): ReturnType<typeof mandates.ask> {
      const answer = mandates.ask(action);
      if (answer.kind === "refuse") deps.workRefused?.(action, action.tool);
      return answer;
    },
  };
}
