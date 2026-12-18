// The agents' internet access policy in server mode (ADR 0012; spec 2026-12-13-05, "Rede dos agentes"): Livre, or only
// the destinations on the server's list, narrowed by a bot's own list. The box's egress gate and the bot's browser gate
// ask checkAgentConnection at each new connection, after the fixed blocks (server/safe-fetch.ts), which no policy opens.
import { isIP } from "node:net";

import { isFixedBlock } from "../safe-fetch.ts";

export interface AgentNetwork { mode: "free" | "allowlist"; destinations: string[] }

export const DEFAULT_AGENT_NETWORK: AgentNetwork = { mode: "free", destinations: [] };

/** The policy config.json holds, Livre when it has none. */
export function agentNetworkOf(config: { agentNetwork?: AgentNetwork }): AgentNetwork {
  return config.agentNetwork ?? { mode: DEFAULT_AGENT_NETWORK.mode, destinations: [] };
}

export type Destination = { kind: "name" | "wildcard" | "address"; host: string; port?: number };

export type AgentNetworkDenial = "outside-policy" | "outside-bot-list";

export interface DestinationEntry { host: string; port: number; bot: string; person: string | null }

/** What a gate reads at each new connection; server/index.ts wires it (2026-12-13-05's minimal wiring, then
 * 2026-12-14-28). */
export interface AgentNetworkSource {
  /** The server's policy, config.json `agentNetwork`. */
  policy(): AgentNetwork;
  /** The bot's own list (`networkAllow`); undefined when it has none. */
  botAllow(bot: string): readonly string[] | undefined;
  /** Livre: a destination reached (destinations-log.ts). */
  record(entry: DestinationEntry): void;
  /** A connection the policy denied, for the Audit log. */
  denied?(entry: DestinationEntry & { reason: AgentNetworkDenial }): void;
}

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const LOCALHOST = /^(?:.+\.)?localhost$/;

/** The host as a resolver reads it (a URL's hostname: lowercase, IDN as punycode, IPv4 in any spelling as dotted, IPv6
 * compressed), without brackets or a trailing dot; null when it is no host. */
function hostOf(text: string): string | null {
  if (!text || /[\s/?#@\\%*[\]]/.test(text.replace(/^\[([^\]]+)\]$/, "$1").replaceAll(":", ""))) return null;
  try {
    const bracketed = isIP(text) === 6 ? `[${text}]` : text;
    return new URL(`http://${bracketed}/`).hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  } catch {
    return null;
  }
}

const validName = (host: string) => host.length <= 253 && host.split(".").every((label) => LABEL.test(label));

/** A destination as an admin writes it: a name, `*.` and a domain, or a public address, with an optional port. */
export function parseDestination(text: string): Destination | { error: "invalid" | "blocked" } {
  let rest = text.trim().toLowerCase();
  let port: number | undefined;
  const bracketed = /^(\[[^\]]+\])(?::(\d+))?$/.exec(rest);
  const named = bracketed || isIP(rest) === 6 ? null : /^([^:]+):(\d+)$/.exec(rest);
  const portText = bracketed?.[2] ?? named?.[2];
  if (bracketed) rest = bracketed[1]!.slice(1, -1);
  else if (named) rest = named[1]!;
  else if (rest.includes(":") && isIP(rest) !== 6) return { error: "invalid" };
  if (portText !== undefined) {
    port = Number(portText);
    if (!/^\d{1,5}$/.test(portText) || port < 1 || port > 65_535) return { error: "invalid" };
  }
  const wildcard = rest.startsWith("*.");
  const host = hostOf(wildcard ? rest.slice(2) : rest);
  if (!host) return { error: "invalid" };
  const withPort = <T extends object>(value: T) => (port === undefined ? value : { ...value, port });
  if (isIP(host)) {
    if (wildcard) return { error: "invalid" };
    return isFixedBlock(host) ? { error: "blocked" } : withPort({ kind: "address" as const, host });
  }
  if (!validName(host)) return { error: "invalid" };
  if (LOCALHOST.test(host)) return { error: "blocked" };
  return withPort({ kind: wildcard ? "wildcard" as const : "name" as const, host });
}

function matches(target: { host: string; port: number }, entries: readonly string[]): boolean {
  const host = hostOf(target.host) ?? target.host.toLowerCase();
  return entries.some((text) => {
    const entry = parseDestination(text);
    if ("error" in entry || (entry.port !== undefined && entry.port !== target.port)) return false;
    return entry.kind === "wildcard" ? host.endsWith(`.${entry.host}`) : host === entry.host;
  });
}

/** Whether the agents may reach `target`: the server's policy, then the bot's own list, which only narrows it. An empty
 * bot list is no list (decisions.md#contratos-da-trilha-b-da-05, item 5). `released`: a site an administrator released
 * for the bot's browser (server/internal-addresses.ts) needs no line in the server's list; only the browser gate says so. */
export function decideAgentNetwork(
  target: { host: string; port: number },
  ctx: { policy: AgentNetwork; botAllow?: readonly string[]; released?: boolean },
): { allow: true } | { allow: false; reason: AgentNetworkDenial } {
  if (!ctx.released && ctx.policy.mode !== "free" && !matches(target, ctx.policy.destinations)) return { allow: false, reason: "outside-policy" };
  if (ctx.botAllow?.length && !matches(target, ctx.botAllow)) return { allow: false, reason: "outside-bot-list" };
  return { allow: true };
}

export type AgentConnectionVerdict =
  | { allow: true; reached(): void }
  | { allow: false; reason: AgentNetworkDenial | "no-identity" | "no-policy" };

const SOURCE_WARNING_EVERY_MS = 60_000;
type SourceOrigin = "the destinations log" | "a denial report";
const lastSourceWarning = new Map<SourceOrigin, number>();

/** One server log line a minute at most for each origin, so a full disk does not flood the log and one failure does
 * not hide the other: what failed and the error's code only, never the token, the destination, the bot or the person. */
function warnSourceFailure(origin: SourceOrigin, error: unknown): void {
  const now = Date.now();
  if (now - (lastSourceWarning.get(origin) ?? -Infinity) < SOURCE_WARNING_EVERY_MS) return;
  lastSourceWarning.set(origin, now);
  const code = (error as { code?: unknown } | null)?.code;
  console.warn(`[agent-network] ${origin} failed${typeof code === "string" ? ` [${code}]` : ""}; connections go on as decided`);
}

/** The one decision both gates ask for each new connection, with who opened it. Unknown who, or no policy to read,
 * denies. In Livre, `reached` records the destination once the connection is open. A source that fails to record or
 * to report a denial changes nothing: the connection goes on as decided, and `reached` and `denied` never throw. */
export function checkAgentConnection(
  target: { host: string; port: number },
  who: { bot: string; person: string | null } | null,
  source: AgentNetworkSource | null,
  options: { released?: boolean } = {},
): AgentConnectionVerdict {
  if (!source) return { allow: false, reason: "no-policy" };
  if (!who) return { allow: false, reason: "no-identity" };
  let policy: AgentNetwork, botAllow: readonly string[] | undefined;
  try {
    policy = source.policy();
    botAllow = source.botAllow(who.bot);
  } catch {
    return { allow: false, reason: "no-policy" };
  }
  const entry: DestinationEntry = { host: target.host, port: target.port, bot: who.bot, person: who.person };
  const decision = decideAgentNetwork(target, { policy, ...(botAllow ? { botAllow } : {}), ...options });
  if (!decision.allow) {
    try { source.denied?.({ ...entry, reason: decision.reason }); } catch (error) { warnSourceFailure("a denial report", error); }
    return decision;
  }
  return {
    allow: true,
    reached: () => {
      if (policy.mode !== "free") return;
      try { source.record(entry); } catch (error) { warnSourceFailure("the destinations log", error); }
    },
  };
}
