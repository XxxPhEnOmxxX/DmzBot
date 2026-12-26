// The agents from outside over this server's records (2026-12-14-28): what authorizes their calls, who is responsible for
// the work they hand on, and the routes where the server's administrator registers them. Not for connecting one
// installation to another.
import { join } from "node:path";

import { atLeast, type BotAccessLevel } from "../../shared/bot-access.ts";
import { authorizeExternalRuntime, externalRuntimeIsActive, type ExternalRuntimeGrant } from "../external-runtime.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { createExternalRuntimeRoutes, externalAgentDetails } from "../routes/external-runtimes.ts";
import type { AutomationAuthority } from "./automation-authority.ts";
import { createExternalAgents, EXTERNAL_AGENTS_FILE, type ExternalAgentsDeps, type ExternalAgentView } from "./external-agents.ts";

export const EXTERNAL_RUNTIMES_FILE = "external-runtimes.json";

export interface ExternalRuntimeGateDeps {
  dataDir: string;
  bot: ExternalAgentsDeps["bot"];
  authority: AutomationAuthority;
  /** The hand-off with this id, as the coordinator saved it. */
  work(id: string): { rootId: string; parentId?: string; requester: { kind: string; runId?: string }; assignee: { botId: string } } | undefined;
  people: { active(): ReadonlyArray<{ key: string; name: string }>; nameOf(key: string): string | null; byKey(key: string): { id: string } | null };
  level(person: string, botId: string): BotAccessLevel;
  open: ExternalAgentsDeps["open"];
  audit(entry: AuditEntry): void;
}

export function createExternalRuntimeGate(deps: ExternalRuntimeGateDeps) {
  const runtimesFile = join(deps.dataDir, EXTERNAL_RUNTIMES_FILE);
  const agents = createExternalAgents({ file: join(deps.dataDir, EXTERNAL_AGENTS_FILE), runtimesFile, bot: deps.bot, authority: deps.authority, open: deps.open });
  deps.authority.register(agents.source);

  /** Who may be responsible for this bot's agents: active people who can chat with it. */
  const people = (botId: string) => (deps.bot(botId) ? deps.people.active().filter((one) => atLeast(deps.level(one.key, botId), "chat")).map(({ key, name }) => ({ key, name })) : []);
  const audit = (actor: string, event: "agents.external-registered" | "agents.external-responsible" | "agents.external-revoked", details: Record<string, string>) => deps.audit({ actor, event, details });
  const recorded = (agent: ExternalAgentView) => externalAgentDetails(agent, (key) => deps.people.byKey(key)?.id);

  return {
    authorize: (header: string | string[] | undefined): ExternalRuntimeGrant | null => authorizeExternalRuntime(runtimesFile, header, deps.bot, agents.managed),
    active: (grant: ExternalRuntimeGrant): boolean => externalRuntimeIsActive(runtimesFile, grant, deps.bot, agents.managed),
    /** Why this call may not run now. Read on every call; the first one that finds the responsible gone tells them. */
    refusal(grant: ExternalRuntimeGrant): string | undefined {
      const id = agents.agentOf(grant);
      return id && deps.authority.check("external-agent", id)
        ? "The person responsible for this agent can't reach its bot now, so this was not done."
        : undefined;
    },
    runId: agents.runId,
    agentOnThread: agents.onThread,
    /** The responsible behind this handed-on work, when an agent from outside began it. */
    ofWork(workId: string): { id: string; person: string; beyond: string[] } | undefined {
      const node = deps.work(workId), root = node && deps.work(node.rootId);
      const found = root?.requester.kind === "external_runtime" && root.requester.runId ? agents.responsibleOfRun(root.requester.runId) : undefined;
      if (!found) return undefined;
      const passed = new Set<string>();
      for (let at = node; at; at = at.parentId ? deps.work(at.parentId) : undefined) passed.add(at.assignee.botId);
      passed.delete(root!.assignee.botId);
      return { ...found, beyond: [...passed] };
    },
    reaches: (person: string, botIds: readonly string[]): boolean => botIds.every((botId) => Boolean(deps.bot(botId)) && atLeast(deps.level(person, botId), "chat")),
    /** Its responsible, while they may still act through it. */
    person(id: string): string | undefined {
      const item = deps.authority.item(id);
      return item && !deps.authority.blocked("external-agent", item) ? item.createdBy : undefined;
    },
    routes: createExternalRuntimeRoutes({ agents, nameOf: deps.people.nameOf, personId: (key) => deps.people.byKey(key)?.id, people, audit }),
    /** The same changes, asked of a bot (app-settings/registry-external-agents.ts). */
    settings: {
      list: () => agents.list().map((one) => ({
        id: one.id, origin: one.origin, botId: one.botId, botName: deps.bot(one.botId)?.name ?? one.botId, name: one.name,
        responsible: one.responsible ? { key: one.responsible, name: deps.people.nameOf(one.responsible) ?? "" } : null, stopped: Boolean(one.pausedReason),
      })),
      people,
      assign(actor: string, id: string, person: string) {
        audit(actor, "agents.external-responsible", recorded(agents.assign(id, person)));
      },
      revoke(actor: string, id: string) {
        const before = agents.list().find((one) => one.id === id);
        agents.revoke(id);
        if (before) audit(actor, "agents.external-revoked", { agent: id, bot: before.botId });
      },
    },
  };
}
