// The agents from outside this server (2026-12-14-28): an engine the server did not start, such as a gateway of another
// program, that holds a standing capability for one conversation. Registered here by who administers the server, or in
// the operator's external-runtimes.json; either may get a responsible, the person it then acts for.
// Security invariants: only a key's fingerprint is kept and it never leaves; the responsible's reach is read again on
// every use (host/automation-authority.ts). This does not connect one installation to another.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";

import type { AutomationPause } from "../../shared/routines.ts";
import { writeFileAtomic } from "../atomic.ts";
import { fileRegistrations, fingerprint, type Registration } from "../external-runtime.ts";
import type { AutomationAuthority, AutomationItem, AutomationSource } from "./automation-authority.ts";

export const EXTERNAL_AGENTS_FILE = "external-agents.json";
const KIND = "external-agent";
const KEY = /^\S{32,4096}$/;

const recordSchema = z.object({
  id: z.string(),
  botId: z.string(),
  /** Absent for the operator's file, which keeps its own binding and key. */
  app: z.object({ name: z.string(), threadId: z.string(), tokenHash: z.string(), createdAt: z.number() }).optional(),
  responsible: z.string().optional(),
  /** Changes with the responsible, so work handed on under one is never taken for the next one's. */
  term: z.string().optional(),
  pausedReason: z.enum(["no-author", "author-inactive", "author-lacks-permission", "author-lacks-access", "awaiting-author"]).optional(),
});
type AgentRecord = z.infer<typeof recordSchema>;

export interface ExternalAgentView {
  id: string;
  origin: "app" | "file";
  botId: string;
  threadId: string;
  name: string;
  responsible: string | undefined;
  pausedReason: AutomationPause | undefined;
}

export interface ExternalAgentsDeps {
  file: string;
  /** The operator's external-runtimes.json. */
  runtimesFile: string;
  bot(id: string): { id: string; name: string; hidden?: boolean; tasks?: ReadonlyArray<{ threadId: string; archivedAt?: number }> } | null | undefined;
  authority: Pick<AutomationAuthority, "blocked" | "removed" | "reconcile">;
  /** A new conversation of the bot, private to this person; undefined when the bot takes none. Nobody else reads it, who
   * registered the agent included. */
  open(botId: string, title: string, person: string): string | undefined;
}

const problem = (status: number, message: string): Error => Object.assign(new Error(message), { status });
const fileId = (botId: string) => `xa_f_${botId}`;
const newTerm = () => randomBytes(6).toString("hex");

export function createExternalAgents(deps: ExternalAgentsDeps) {
  let records: AgentRecord[] = [];
  try {
    const saved = z.object({ v: z.literal(1), agents: z.array(recordSchema) }).safeParse(JSON.parse(readFileSync(deps.file, "utf8")));
    if (saved.success) records = saved.data.agents;
  } catch {
    // none yet, or unreadable: no agent registered here
  }
  const save = () => writeFileAtomic(deps.file, JSON.stringify({ v: 1, agents: records }), { mode: 0o600 });
  const find = (id: string) => records.find((one) => one.id === id);
  const replace = (next: AgentRecord) => {
    records = [...records.filter((one) => one.id !== next.id), next];
    save();
  };
  const fromFile = () => new Map(fileRegistrations(deps.runtimesFile).map((one) => [fileId(one.botId), one]));

  /** Every agent that exists now: the ones registered here and the operator's file. */
  function list(): ExternalAgentView[] {
    const operator = fromFile();
    const of = (id: string, origin: "app" | "file", botId: string, threadId: string, name: string): ExternalAgentView =>
      ({ id, origin, botId, threadId, name, responsible: find(id)?.responsible, pausedReason: find(id)?.pausedReason });
    return [
      ...records.flatMap((one) => (one.app ? [of(one.id, "app", one.botId, one.app.threadId, one.app.name)] : [])),
      ...[...operator].map(([id, one]) => of(id, "file", one.botId, one.threadId, deps.bot(one.botId)?.name ?? one.botId)),
    ];
  }

  function mustReach(botId: string, person: string): void {
    if (deps.authority.blocked(KIND, { botId, createdBy: person })) throw problem(400, "Choose an active person who has access to the bot.");
  }

  /** The agent works in a conversation of its responsible's own: whoever takes it over starts in a new one. */
  function conversation(botId: string, name: string, person: string): string {
    const threadId = deps.open(botId, name, person);
    if (!threadId) throw problem(400, "That bot takes no new conversation.");
    return threadId;
  }
  const open = (botId: string, threadId: string) => deps.bot(botId)?.tasks?.some((one) => one.threadId === threadId && one.archivedAt === undefined) === true;

  const source: AutomationSource = {
    kind: KIND,
    list: () => list().flatMap((one): AutomationItem[] => (one.responsible
      ? [{ id: one.id, name: one.name, botId: one.botId, createdBy: one.responsible, enabled: !one.pausedReason, ...(one.pausedReason ? { pausedReason: one.pausedReason } : {}) }]
      : [])),
    pause(id, reason) {
      const one = find(id);
      if (one) replace({ ...one, pausedReason: reason });
    },
    resume(id) {
      const one = find(id);
      if (!one) return;
      const { pausedReason: _, ...rest } = one;
      replace(rest);
    },
    cancelQueued() {},
  };

  return {
    source,
    list,
    /** What authorizes a call, beside the operator's file (external-runtime.ts). */
    managed: (): Registration[] => records.flatMap((one) => (one.app
      ? [{ botId: one.botId, threadId: one.app.threadId, tokenHash: one.app.tokenHash, agentId: one.id }]
      : [])),
    register(input: { botId: string; name: string; token: string; responsible: string }): ExternalAgentView {
      const name = input.name.trim();
      if (!name || name.length > 80) throw problem(400, "Give the agent a name of up to 80 characters.");
      if (!KEY.test(input.token)) throw problem(400, "The key needs at least 32 characters, with no spaces.");
      const bot = deps.bot(input.botId);
      if (!bot || bot.hidden) throw problem(400, "Choose a bot.");
      mustReach(input.botId, input.responsible);
      const tokenHash = fingerprint(input.token);
      if ([...fileRegistrations(deps.runtimesFile), ...records.flatMap((one) => (one.app ? [one.app] : []))].some((one) => one.tokenHash === tokenHash)) {
        throw problem(400, "That key is already in use. Make a new one.");
      }
      const id = `xa_${randomBytes(12).toString("hex")}`;
      replace({ id, botId: input.botId, app: { name, threadId: conversation(input.botId, name, input.responsible), tokenHash, createdAt: Date.now() }, responsible: input.responsible, term: newTerm() });
      return list().find((one) => one.id === id)!;
    },
    assign(id: string, responsible: string): ExternalAgentView {
      const known = list().find((one) => one.id === id);
      if (!known) throw problem(404, "There is no such agent.");
      mustReach(known.botId, responsible);
      const { pausedReason: _, ...kept } = find(id) ?? { id, botId: known.botId };
      const app = kept.app && (kept.responsible !== responsible || !open(kept.botId, kept.app.threadId))
        ? { ...kept.app, threadId: conversation(kept.botId, kept.app.name, responsible) }
        : kept.app;
      replace({ ...kept, ...(app ? { app } : {}), responsible, term: kept.responsible === responsible && kept.term ? kept.term : newTerm() });
      deps.authority.reconcile();
      return list().find((one) => one.id === id)!;
    },
    revoke(id: string): void {
      const one = find(id);
      if (!one?.app) {
        if (fromFile().has(id)) throw problem(400, "This agent is registered in the operator's file; remove it there.");
        throw problem(404, "There is no such agent.");
      }
      records = records.filter((other) => other.id !== id);
      save();
      deps.authority.removed(id);
    },
    /** The requester id of the work an agent hands on. */
    runId(grant: { botId: string; threadId: string; agentId?: string }): string {
      const one = find(grant.agentId ?? fileId(grant.botId));
      return one?.responsible && one.term ? `external-agent:${one.id}:${one.term}` : `external-runtime:${grant.botId}:${grant.threadId}`;
    },
    /** The responsible behind the work of this run, if the one who handed it on still is. */
    responsibleOfRun(runId: string): { id: string; person: string } | undefined {
      const [, id, term] = /^external-agent:([\w-]+):(\w+)$/.exec(runId) ?? [];
      const one = id === undefined ? undefined : find(id);
      return one?.responsible && one.term === term ? { id: one.id, person: one.responsible } : undefined;
    },
    /** Why a call of this grant may not run now; undefined when it may, or when nobody is responsible yet. */
    /** The agent, with someone responsible, whose own conversation this is. */
    onThread: (threadId: string): string | undefined => [
      ...records.map((one) => ({ id: one.id, threadId: one.app?.threadId })), ...[...fromFile()].map(([id, one]) => ({ id, threadId: one.threadId })),
    ].find((one) => one.threadId === threadId && find(one.id)?.responsible)?.id,
    agentOf: (grant: { botId: string; agentId?: string }): string | undefined => {
      const id = grant.agentId ?? fileId(grant.botId);
      return find(id)?.responsible ? id : undefined;
    },
  };
}

export type ExternalAgents = ReturnType<typeof createExternalAgents>;
