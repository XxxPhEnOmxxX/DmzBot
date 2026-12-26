// Which config.json MCP servers each bot's turns start: those released to it (ADR 0025), among every bot's and the
// bot's own, minus any that does not start.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";
import type { AppConfig } from "../config.ts";
import { customMcpServers } from "../config.ts";
import type { McpServerSpec, StdioMcpSpec } from "../contracts.ts";
import { addBotMcpServer, claimBotMcpServers, keepForBot, withoutBotMcpServers, type BotKept, type BotMcpServerAdd } from "../mcp-bot-servers.ts";
import { MCP_RESTART_ENV } from "../mcp-app-catalog.ts";
import { grantMover, grantServersMark, storedGrantSpec, type GrantServer } from "../mcp-grant-spec.ts";
import { createMcpHealth, nameList, toolLabel, type McpHealthDeps } from "../mcp-health.ts";
import { probeMcpServer } from "../mcp-probe.ts";
import { closedToTurns, mcpConnector } from "../postiz/release.ts";
import { userError } from "../user-errors.ts";
import { connectorFetch } from "../safe-fetch.ts";
import { startCheckTimeout } from "../mcp-start-time.ts";
import { isRemoteMcpServer, parseStoredMcpServer, type StoredRemoteMcpServer, type StoredStdioMcpServer } from "../mcp-registry.ts";
import type { McpKeys } from "../vault/mcp-keys.ts";
import { canUseMcpServer } from "../../shared/tool-scope.ts";
import { mcpResource, type ResourceGrantChange } from "../../shared/resource-grants.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import { brokersTurns, revokeMcpGrantsWhere } from "../bot-box/broker-mcp.ts";
import { mcpCutTakesEffect, watchMcpGrants } from "./mcp-grants.ts";
import { brokeredServer, type BrokerPath } from "../bot-box/broker-probe.ts";
import { createMcpUrlChecks, initializeAnswer, withoutRedirects } from "./mcp-url-checks.ts";

type Bot = { id: string; name: string; mcpServers?: string[]; toolScope?: unknown; alwaysAllow?: string[] };
/** A server left out of a bot's turns, with why; `key`: its Vault key is off, as against it not starting. */
export type McpServerOff = { name: string; error: string; key?: true };

export interface McpServersHostDeps {
  dataDir: string;
  cfg(): AppConfig;
  persist(next: Record<string, unknown>): void;
  bots(): readonly Bot[];
  /** Which bots may use each company server (ADR 0025): a server not released to a bot is not the bot's. */
  grants: Pick<ResourceGrants, "granted" | "grant" | "revoke" | "forgetResource" | "forgetBot" | "subscribe">;
  /** One plain line for the person about `bot`. */
  tell(text: string, bot: { id: string; name: string }): void;
  /** Whether this bot's AI starts config.json servers at all. */
  startsServers(botId: string): boolean;
  /** Whether bots' turns run boxed here, each seeing only its own folders. */
  boxed(): boolean;
  start?: McpHealthDeps["start"];
  /** The servers each person connects with their own key: never checked on their own, which would send no one's key. */
  personMcp?(): readonly string[];
  /** How a URL server is checked: initializeAnswer. */
  probeUrl?: typeof initializeAnswer;
  /** The credential broker bots' turns reach URL servers through, or null where turns aren't boxed. */
  botsPath?(): BrokerPath | null;
  /** A server's `vault:<id>` keys, read when it is launched or called. */
  keys?: McpKeys;
  /** Drops a server's sign-in: its tokens and any sign-in still open. */
  forgetSignIn?(name: string): void;
  /** Rewrites the bot's saved "Always allow" grants with `move`, which answers null when it changes nothing. */
  moveGrants?(bot: Bot, move: (keys: readonly string[]) => string[] | null): void;
}

const CLAIMED_FILE = (dataDir: string) => join(dataDir, "mcp-bot-servers.json");

/** What the person hears once when servers in one bot's folder became that bot's own. */
export function claimedNotice(botName: string, names: readonly string[]): string {
  const tools = names.toSorted().map(toolLabel);
  return tools.length === 1
    ? `The ${tools[0]} tool only works for ${botName}, so it's off for your other bots.`
    : `The ${nameList(tools)} tools only work for ${botName}, so they're off for your other bots.`;
}

/** The enabled command servers this computer starts, by name, with the bot each is for. */
export function enabledCommandServers(cfg: AppConfig): Record<string, StdioMcpSpec & { bot?: string }> {
  const out: Record<string, StdioMcpSpec & { bot?: string }> = {};
  for (const [name, raw] of Object.entries(cfg.mcpServers ?? {})) {
    const parsed = parseStoredMcpServer(name, raw);
    if (!parsed.ok || isRemoteMcpServer(parsed.server) || !parsed.server.enabled || parsed.server.runsOn) continue;
    const { command, args, env, bot } = parsed.server;
    out[name] = { command, args, env, ...(bot ? { bot } : {}) };
  }
  return out;
}

/** The enabled URL servers this computer's bots reach, by name. */
export function enabledUrlServers(cfg: AppConfig): Record<string, StoredRemoteMcpServer> {
  const out: Record<string, StoredRemoteMcpServer> = {};
  for (const [name, raw] of Object.entries(cfg.mcpServers ?? {})) {
    const parsed = parseStoredMcpServer(name, raw);
    if (parsed.ok && isRemoteMcpServer(parsed.server) && parsed.server.enabled && !parsed.server.runsOn) out[name] = parsed.server;
  }
  return out;
}

/** Whether this listed server's key is gone from the Vault: said beside it, so the person knows to give it a new one. */
function keyRemoved(keys: McpKeys, cfg: AppConfig, name: string): boolean {
  const parsed = parseStoredMcpServer(name, cfg.mcpServers?.[name]);
  if (!parsed.ok) return false;
  const resolved = keys.resolve(name, parsed.server);
  return !resolved.ok && resolved.reason === "removed";
}

/** An engine keeps a command server's process across turns and starts a new one only when its spec changes (Claude Code,
 * for its warm session), so a restart has to show in the spec. Counted since this server started: its processes go with it. */
function withRestarts(servers: Record<string, McpServerSpec>, restarts: ReadonlyMap<string, number>): Record<string, McpServerSpec> {
  return Object.fromEntries(Object.entries(servers).map(([name, server]) => {
    const count = restarts.get(name);
    return [name, count && "command" in server ? { ...server, env: { ...server.env, [MCP_RESTART_ENV]: String(count) } } : server];
  }));
}

export function createMcpServersHost(deps: McpServersHostDeps) {
  const released = (botId: string, name: string): boolean => deps.grants.granted(botId, mcpResource(name));
  const configured = (bot: Bot): Record<string, McpServerSpec> => Object.fromEntries(
    Object.entries(customMcpServers(deps.cfg(), bot.mcpServers, bot.id)).filter(([name]) => released(bot.id, name)));
  /** The bot's servers with their Vault keys read, and those whose key it can't have now, with why. `unread`: those of
   * them that only wait for a turn to read a linked manager, as configured. */
  const keyed = (bot: Bot): { servers: Record<string, McpServerSpec>; off: McpServerOff[]; unread: Record<string, McpServerSpec> } => {
    const servers: Record<string, McpServerSpec> = {}, off: McpServerOff[] = [], unread: Record<string, McpServerSpec> = {};
    for (const [name, server] of Object.entries(configured(bot))) {
      const resolved = deps.keys ? deps.keys.resolve(name, server, bot.id) : { ok: true as const, server };
      if (resolved.ok) servers[name] = resolved.server;
      else {
        off.push({ name, error: resolved.why, key: true });
        if (resolved.reason === "unread") unread[name] = server;
      }
    }
    return { servers, off, unread };
  };
  /** None on an AI that starts no servers, and only those its tool selection reaches. */
  const started = (bot: Bot): string[] => (deps.startsServers(bot.id) ? Object.keys(configured(bot)).filter((name) => canUseMcpServer(bot.toolScope, name)) : []);
  const asBot = (botId: string) => {
    const own = join(deps.dataDir, "workspaces", botId);
    return { id: botId, cwd: existsSync(own) ? own : deps.dataDir };
  };
  const start: McpHealthDeps["start"] = deps.start ?? (async (name, server, botId, afterTimeout) => {
    await deps.keys?.warm(name, server);
    const keyedStart = deps.keys ? deps.keys.resolve(name, server) : { ok: true as const, server };
    if (!keyedStart.ok) return { ok: false, error: keyedStart.why };
    const result = await probeMcpServer({ ...keyedStart.server, enabled: true }, startCheckTimeout(server.command, afterTimeout), undefined, { asBot: asBot(botId) });
    return result.ok ? { ok: true } : { ok: false, error: result.error, ...(result.reason === "timeout" ? { timeout: true as const } : {}) };
  });
  const checks = createMcpHealth({
    file: join(deps.dataDir, "mcp-health.json"),
    // A server whose Vault key is off is not started: it is off for that reason, not because it failed.
    servers: () => Object.fromEntries(Object.entries(enabledCommandServers(deps.cfg())).filter(([name, server]) => !deps.keys || deps.keys.resolve(name, server).ok)),
    users: (name) => deps.bots().filter((bot) => started(bot).includes(name)),
    start,
    tell: deps.tell,
  });
  const urls = createMcpUrlChecks({
    servers: () => {
      const personal = new Set(deps.personMcp?.() ?? []);
      return Object.fromEntries(Object.entries(enabledUrlServers(deps.cfg())).filter(([name]) => !personal.has(name)));
    },
    users: (name) => deps.bots().filter((bot) => started(bot).includes(name)),
    probe: async (name, server) => {
      const stored = server as StoredRemoteMcpServer;
      await deps.keys?.warm(name, stored);
      const resolved = deps.keys ? deps.keys.resolve(name, stored) : { ok: true as const, server: stored };
      // A server whose Vault key is off is off for that reason (keyed), not checked: no answer either way.
      if (!resolved.ok || !("url" in resolved.server)) return { ok: false };
      const probe = deps.probeUrl ?? initializeAnswer, path = deps.botsPath?.() ?? null;
      const connector = mcpConnector(name);
      if (!path) return probe(resolved.server, connector ? { fetch: withoutRedirects(connectorFetch(connector)) } : undefined);
      const brokered = brokeredServer(path, name, resolved.server);
      try {
        return await probe({ ...resolved.server, url: brokered.url, headers: {} }, { fetch: withoutRedirects(brokered.fetch) });
      } finally {
        await brokered.done();
      }
    },
    tell: deps.tell,
    file: join(deps.dataDir, "mcp-url-checks.json"),
  });
  const restarts = new Map<string, number>();
  const health = {
    ...checks,
    changed(name: string): void { restarts.set(name, (restarts.get(name) ?? 0) + 1); checks.changed(name); urls.changed([name]); },
    engineFailed(botId: string, names: readonly string[]): void { checks.engineFailed(botId, names); urls.engineFailed(names); },
    async settled(): Promise<void> { await Promise.all([checks.settled(), urls.settled()]); },
  };

  /** Each bot's URL servers its next turn leaves out: on an internal address nobody released, with no box in between.
   * Read again before every turn (prepare). */
  const closed = new Map<string, Set<string>>();
  const findClosed = async (bot: Bot): Promise<void> => {
    const found = new Set<string>();
    if (!brokersTurns()) {
      for (const [name, server] of Object.entries(configured(bot))) {
        if ("url" in server && await closedToTurns(name, server.url)) found.add(name);
      }
    }
    closed.set(bot.id, found);
  };
  const open = (bot: Bot, servers: Record<string, McpServerSpec>): Record<string, McpServerSpec> =>
    Object.fromEntries(Object.entries(servers).filter(([name]) => !closed.get(bot.id)?.has(name)));
  const usable = (bot: Bot, servers: Record<string, McpServerSpec>): Record<string, McpServerSpec> => withRestarts(urls.usable(health.usable(bot.id, open(bot, servers))), restarts);
  const mounted = (bot: Bot): Record<string, McpServerSpec> => usable(bot, keyed(bot).servers);
  /** Which servers the bot has, for a question asked between turns: `mounted`, and those whose key a turn has yet to
   * read. Never to start or call one: theirs still holds the pointer. */
  const declared = (bot: Bot): Record<string, McpServerSpec> => { const { servers, unread } = keyed(bot); return usable(bot, { ...servers, ...unread }); };
  /** `servers` as a saved "Always allow" names them (mcp-grant-spec.ts): no Vault key's value and no restart count. */
  const grantSpecs = (servers: Record<string, McpServerSpec>): Record<string, McpServerSpec> => {
    const stored = deps.cfg().mcpServers ?? {};
    return Object.fromEntries(Object.entries(servers).map(([name, server]) => [name, storedGrantSpec(name, stored[name]) ?? server]));
  };
  /** Grants an earlier version tied to a key's value or a restart count move to the server as it is named now: once for
   * a bot's servers as they are, so a turn whose servers have not changed since does none of this. A failed save changes
   * nothing: the next turn tries again, and until then those tools ask as they did. */
  const movedFor = new Map<string, string>();
  const moveGrants = (bot: Bot): void => {
    if (!deps.moveGrants) return;
    const started = mounted(bot), names = grantSpecs(started);
    const servers: Record<string, GrantServer> = Object.fromEntries(Object.keys(started).map((name) => [name, { names: names[name]!, started: started[name]! }]));
    const mark = grantServersMark(servers);
    if (movedFor.get(bot.id) === mark) return;
    try {
      deps.moveGrants(bot, grantMover(servers));
      movedFor.set(bot.id, mark);
    } catch {
      console.error("[mcp] Could not move this bot's saved tool permissions to their new form.");
    }
  };

  watchMcpGrants(deps.grants);
  /** A release came or went: the broker drops the tokens of whoever lost a server, at once, and the server is started and
   * checked again, so no engine keeps the process it had. */
  const releasesChanged = (changes: ResourceGrantChange[]): void => {
    const names = new Set<string>();
    for (const { resource, reason } of changes) {
      // A removed server is checked by whoever removed it, once the configuration no longer has it.
      if (resource.startsWith("mcp:") && reason !== "resource-removed") names.add(resource.slice("mcp:".length));
    }
    revokeMcpGrantsWhere((botId, name) => !released(botId, name));
    queueMicrotask(() => { for (const name of names) health.changed(name); });
  };
  deps.grants.subscribe(releasesChanged);

  return {
    health,
    released,
    /** For whoever takes a release back, to say when it takes effect (mcp-grants.ts). */
    cutTakesEffect: (name: string): "now" | "next-turn" => mcpCutTakesEffect(name, deps.cfg().mcpServers?.[name], Boolean(deps.botsPath?.())),
    /** How Test starts a command server: as the turns of its bot, or of any bot. */
    probeAs: (server: { bot?: string }) => (server.bot ? asBot(server.bot) : {}),
    mounted,
    declared,
    grantSpecs,
    /** The servers set for this bot, started or not: who a change to one reaches. */
    given: (bot: Bot): string[] => Object.keys(configured(bot)),
    /** Before a turn: any Vault key its servers read from a linked password manager, and the first start checks. */
    prepare: async (bot: Bot): Promise<void> => {
      if (deps.keys) {
        for (const [name, raw] of Object.entries(deps.cfg().mcpServers ?? {})) {
          const parsed = !released(bot.id, name) || (bot.mcpServers && !bot.mcpServers.includes(name)) ? null : parseStoredMcpServer(name, raw);
          if (parsed?.ok && parsed.server.enabled) await deps.keys.warm(name, parsed.server);
        }
      }
      await findClosed(bot);
      await health.prepare(bot.id, started(bot));
      moveGrants(bot);
    },
    off: (bot: Bot): McpServerOff[] => [...[...closed.get(bot.id) ?? []].filter((name) => canUseMcpServer(bot.toolScope, name)).map((name) => ({ name, error: userError("serverError.addresses.mcpNotReleased").error })), ...health.off(bot.id, started(bot)), ...urls.off(started(bot).filter((name) => !closed.get(bot.id)?.has(name))), ...keyed(bot).off.filter(({ name }) => canUseMcpServer(bot.toolScope, name))],
    listing: <T extends { name: string }>(server: T): T & { offFor?: string[]; keyOff?: true } => {
      const offFor = [...health.offFor(server.name), ...urls.offFor(server.name)];
      const keyGone = deps.keys ? keyRemoved(deps.keys, deps.cfg(), server.name) : false;
      return { ...server, ...(offFor.length ? { offFor } : {}), ...(keyGone ? { keyOff: true as const } : {}) };
    },
    /** A Vault item changed or went: every server it was given to is checked again. */
    keyChanged(item: string): void {
      for (const name of deps.keys?.usedBy(item) ?? []) health.changed(name);
    },
    botAdd: (current: Record<string, unknown>, body: unknown, botId: string): BotMcpServerAdd => addBotMcpServer(current, body, botId, deps.dataDir, deps.boxed()),
    botKeep: (server: StoredStdioMcpServer, botId: string): BotKept => keepForBot(server, botId, deps.dataDir, deps.boxed()),
    botDeleted(botId: string): void {
      deps.grants.forgetBot(botId, "system");
      const before = deps.cfg().mcpServers;
      const next = withoutBotMcpServers(before, botId);
      if (!next) return;
      deps.persist(next);
      for (const name of Object.keys(before ?? {})) {
        if (Object.hasOwn(next, name)) continue;
        try {
          deps.keys?.forgetServer(name);
        } finally {
          deps.forgetSignIn?.(name);
        }
      }
    },
    /** At start: the first time bots run boxed here, servers in one existing bot's folders become its own (said once);
     * then every server is checked. A server added after that stays as it was added. */
    boot(): void {
      if (deps.boxed() && !existsSync(CLAIMED_FILE(deps.dataDir))) {
        const bots = deps.bots();
        const claimed = claimBotMcpServers(deps.cfg().mcpServers, deps.dataDir, (botId) => bots.some((bot) => bot.id === botId));
        if (claimed) deps.persist(claimed.next);
        writeFileAtomic(CLAIMED_FILE(deps.dataDir), JSON.stringify({ claimedAt: Date.now() }), { mode: 0o600 });
        for (const [botId, names] of Object.entries(claimed?.claimed ?? {})) {
          const bot = bots.find((candidate) => candidate.id === botId);
          if (bot && bots.length > 1) deps.tell(claimedNotice(bot.name, names), bot);
        }
      }
      health.checkAll();
      urls.checkAll();
    },
  };
}

export type McpServersHost = ReturnType<typeof createMcpServersHost>;
