// Which tool request may be remembered, under which key, and whether it already is.
import { storedGrantSpec } from "../mcp-grant-spec.ts";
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
}

export interface ToolGrantDeps {
  connections: Pick<TeamConnectionsHost, "personMcp" | "turnPerson" | "people">;
  /** A server as config.json holds it. */
  stored(name: string): unknown;
}

// `own-tool:<person>:<server>:<the key the company's server would get>`: it is never in a bot's own list, so a list that
// travels with the bot can't answer for a person.
const OWN = /^own-tool:(p_[\w-]{22}):([a-z][a-z0-9_-]{0,31}):/;

export function createToolGrants(deps: ToolGrantDeps) {
  const own = (server: string) => deps.connections.personMcp().includes(server);
  return {
    /** The servers each person connects, so a flattened tool name is still told apart. */
    named: (): Record<string, true> => Object.fromEntries(deps.connections.personMcp().map((name) => [name, true])),

    ask(input: ToolGrantAsk): { key: string | null; allowed: boolean } {
      const { tool } = input;
      if (tool && own(tool.server)) {
        // Security: never from a list of the bot's, nor under the engine's own name for it.
        const person = deps.connections.turnPerson(input.threadId, input.generation, input.botId);
        const spec = person ? storedGrantSpec(tool.server, deps.stored(tool.server)) : null;
        const base = spec ? providerResolvedToolAllowKey(input.instanceId, tool, input.name, spec, input.summary) : null;
        if (!person || !base) return { key: null, allowed: false };
        const key = `own-tool:${person}:${tool.server}:${base}`;
        return { key, allowed: deps.connections.people.toolGrants(person, input.botId).includes(key) };
      }
      const config = tool ? providerToolConfig(tool.server, input.configured, input.provider) : undefined;
      const key = config === undefined ? null : providerResolvedToolAllowKey(input.instanceId, tool, input.name, config, input.summary);
      return { key, allowed: savedToolGrant(key, ...input.lists) };
    },

    /** Saves a person's own grant; null for a key that is the bot's. */
    save(auth: RequestAuth, botId: string, key: string): { status: 200 | 400 | 403 } | null {
      if (!key.startsWith("own-tool:")) return null;
      const [, person, server] = OWN.exec(key) ?? [];
      if (auth.kind !== "session" || !person || !server || personKey(auth.session) !== person) return { status: 403 };
      return { status: deps.connections.people.addToolGrant(person, botId, server, key) ? 200 : 400 };
    },
  };
}
