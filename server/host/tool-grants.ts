// Which tool request may be remembered, under which key, and whether it already is.
import { storedGrantSpec } from "../mcp-grant-spec.ts";
import { isRemoteMcpServer, parseStoredMcpServer } from "../mcp-registry.ts";
import { personKey } from "../person-key.ts";
import { providerResolvedToolAllowKey, providerToolConfig, savedToolGrant, type ProviderMcpTool } from "../provider-tool-allow.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { TeamConnectionsHost } from "./team-connections-host.ts";

export interface ToolGrantAsk {
  botId: string;
  threadId: string;
  generation: string | undefined;
  instanceId: string;
  tool: ProviderMcpTool | null;
  name: string;
  summary?: string;
  provider?: string;
  configured: Record<string, unknown>;
  lists: Array<readonly string[] | undefined>;
  /** The turn is held for a person without bots.trust (approval-floor.ts): the bot's grants neither count nor are offered. */
  botGrantsOff?: boolean;
}

export interface ToolGrantDeps {
  connections: Pick<TeamConnectionsHost, "personMcp" | "turnPerson" | "people" | "serves" | "ownTargets">;
  /** A server as config.json holds it. */
  stored(name: string): unknown;
  /** The servers a bot has, before anyone's own sign-in is attached. */
  mounted(bot: { id: string; name: string }): Record<string, unknown>;
}

// `own-tool:<person>:<server>:<the key the company's server would get>`: it is never in a bot's own list, so a list that
// travels with the bot can't answer for a person.
const OWN = /^own-tool:(p_[\w-]{22}):([a-z][a-z0-9_-]{0,31}):/;

export function createToolGrants(deps: ToolGrantDeps) {
  const own = (server: string) => deps.connections.personMcp().includes(server);
  /** Whether she holds a live key or sign-in for it, at the address it has now. */
  const connected = (person: string, server: string): boolean => {
    const parsed = parseStoredMcpServer(server, deps.stored(server));
    if (!parsed.ok || !isRemoteMcpServer(parsed.server)) return false;
    const at = deps.connections.ownTargets(server, parsed.server.url);
    const { people } = deps.connections;
    return people.key(person, server, at.key) !== null || (at.signIn !== null && people.oauth(person).authState(server, at.signIn) === "signed-in");
  };
  const lookup = (input: Omit<ToolGrantAsk, "threadId" | "generation">, personOf: () => string | null): { key: string | null; allowed: boolean } => {
    const { tool } = input;
    if (tool && own(tool.server)) {
      // Security: never from a list of the bot's, nor under the engine's own name for it.
      const person = personOf();
      const spec = person ? storedGrantSpec(tool.server, deps.stored(tool.server)) : null;
      const base = spec ? providerResolvedToolAllowKey(input.instanceId, tool, input.name, spec, input.summary) : null;
      if (!person || !base) return { key: null, allowed: false };
      const key = `own-tool:${person}:${tool.server}:${base}`;
      return { key, allowed: deps.connections.people.toolGrants(person, input.botId).includes(key) };
    }
    if (input.botGrantsOff) return { key: null, allowed: false };
    const config = tool ? providerToolConfig(tool.server, input.configured, input.provider) : undefined;
    const key = config === undefined ? null : providerResolvedToolAllowKey(input.instanceId, tool, input.name, config, input.summary);
    return { key, allowed: savedToolGrant(key, ...input.lists) };
  };
  return {
    /** The servers each person connects, so a flattened tool name is still told apart. */
    named: (): Record<string, true> => Object.fromEntries(deps.connections.personMcp().map((name) => [name, true])),

    /** Which of a bot's servers are each person's: what the preview of its prompt names. */
    ownOf: (bot: { id: string; name: string }): string[] => Object.keys(deps.mounted(bot)).filter(own),

    ask: (input: ToolGrantAsk) => lookup(input, () => deps.connections.turnPerson(input.threadId, input.generation, input.botId)),

    /** Whether a tool of an MCP server is already allowed for a call no turn makes; `person`: whose own server it is. */
    saved: ({ tool, person, ...input }: Pick<ToolGrantAsk, "botId" | "instanceId" | "configured" | "lists"> & { tool: ProviderMcpTool; person: string | null }): boolean =>
      lookup({ ...input, tool, name: `mcp__${tool.server}__${tool.tool}` }, () => person).allowed,

    /** Saves a person's own grant; null for a key that is the bot's. */
    save(auth: RequestAuth, botId: string, key: string): { status: 200 | 400 | 403 } | null {
      if (!key.startsWith("own-tool:")) return null;
      const [, person, server] = OWN.exec(key) ?? [];
      if (auth.kind !== "session" || !person || !server || personKey(auth.session) !== person) return { status: 403 };
      // Security: what she may give is what a turn of hers could use now, as `ask` reads it.
      if (!own(server) || !deps.connections.serves(person, botId) || !connected(person, server)) return { status: 403 };
      return { status: deps.connections.people.addToolGrant(person, botId, server, key) ? 200 : 400 };
    },
  };
}
