// What the mcp_server tool's release actions (routes/internal-mcp-release.ts) read for one bot in one conversation: who
// is asking, the automation's mandate, the company's resources and the released addresses.
import { defaultBotPerson } from "../../shared/default-bot.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { audienceWithin } from "../bot-visibility.ts";
import * as composio from "../composio.ts";
import type { AppConfig } from "../config.ts";
import { audienceOf } from "../unit-audience.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import { personKeyOf } from "../person-key.ts";
import { createResourceRelease } from "../resource-release.ts";
import { createMcpShare, type McpShare, type ShareProposal } from "../routes/internal-mcp-release.ts";
import type { BotRecord, Store } from "../store.ts";
import { unitLine } from "../unit-grants.ts";
import { releasedAddressList } from "./internal-addresses.ts";
import type { MandateHost } from "./mandate.ts";
import type { McpServersHost } from "./mcp-servers-host.ts";
import type { StudioHost } from "./studio-host.ts";
import type { TeamConnectionsHost } from "./team-connections-host.ts";
import type { createTurnActors } from "./turn-actor.ts";

export interface McpShareHostDeps {
  store: Pick<Store, "bot" | "bots">;
  cfg: AppConfig;
  teamConnections: Pick<TeamConnectionsHost, "turnPerson" | "personApps">;
  mcpServersHost: Pick<McpServersHost, "cutTakesEffect">;
  identity: {
    resourceGrants: ResourceGrants;
    org: { read(): { units: ReadonlyMap<string, { id: string; name: string; parentId: string | null; archived: boolean }> } };
    people: { permissionsOf(key: string): ReadonlySet<Permission> | null; byKey(key: string): { id: string } | null; isActive(key: string): boolean };
  };
  /** Built after this module, so read when used. */
  mandates(): Pick<MandateHost, "unattended" | "ask">;
  /** server/turn-taint.ts `turnReadOutside`. */
  readOutside(threadId: string): boolean;
  /** Whom a turn acts for, by key. */
  turns: Pick<ReturnType<typeof createTurnActors>, "turnActorOf">;
  /** The Studio's executor; built after this module, so read when used. */
  studio(): Pick<StudioHost["tool"], "operations" | "viewer">;
}

export function createMcpShareHost(deps: McpShareHostDeps) {
  return (sender: BotRecord, threadId: string, generation: string | undefined, say: { propose(proposal: ShareProposal): { text: string }; language(): string | undefined }): McpShare => {
    const turn = { botId: sender.id, threadId, generation: generation ?? "" };
    // With no generation a card's answer is applying: a person is there.
    const unattended = () => (generation === undefined ? null : deps.mandates().unattended(turn));
    const personId = (key: string | null | undefined) => (key ? deps.identity.people.byKey(key)?.id : undefined);
    const told = (bot: BotRecord) => bot.id === sender.id || audienceWithin(audienceOf(sender), audienceOf(bot));
    return createMcpShare({
      release: createResourceRelease({
        grants: deps.identity.resourceGrants,
        mcpServers: () => deps.cfg.mcpServers ?? {},
        connectedApps: async () => (composio.configured(deps.cfg) ? composio.connectedServiceSlugs(deps.cfg) : []),
        personApps: () => deps.teamConnections.personApps(),
        bot: (id) => deps.store.bot(id) ?? null,
        cutTakesEffect: deps.mcpServersHost.cutTakesEffect,
      }),
      // Security: everyone who sees this chat may see the names, so a restricted bot's name stays with its own audience.
      bots: () => deps.store.bots.filter((bot) => !bot.hidden && told(bot)),
      // Security: what somebody else's own bot uses is theirs, so it is not even counted.
      everyBot: () => deps.store.bots.filter((bot) => !bot.hidden && (!defaultBotPerson(bot) || told(bot))),
      groups: () => [...deps.identity.org.read().units.values()].filter((unit) => !unit.archived),
      lineOf: (botId) => unitLine(deps.identity.org.read().units, deps.store.bot(botId)?.unitId),
      stands: (node) => {
        const [kind, id = ""] = node.split(":");
        return kind === "bot" ? Boolean(deps.store.bot(id)) : kind !== "unit" || deps.identity.org.read().units.get(id)?.archived === false;
      },
      unattended,
      askMandate: (target) => deps.mandates().ask({ ...turn, cls: "grant-access", tool: "mcp_server", server: "agents", target }),
      may: (key, permission) => deps.identity.people.permissionsOf(key)?.has(permission) === true,
      readOutside: () => deps.readOutside(threadId),
      addresses: releasedAddressList,
      // Who answered a card comes by id, and who asked in a turn by key.
      studio: (person) => {
        const key = person === null ? deps.turns.turnActorOf(threadId, generation ?? "") : personKeyOf(person);
        const viewer = key && deps.identity.people.isActive(key) ? deps.studio().viewer(key) : null;
        return viewer ? { operations: deps.studio().operations, viewer, botId: sender.id } : null;
      },
      actor: () => personId(unattended()?.responsible ?? deps.teamConnections.turnPerson(threadId, generation, sender.id)) ?? "system",
      ...say,
    });
  };
}
