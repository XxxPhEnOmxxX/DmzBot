// A server each person connects, reached from where no turn of theirs is running: a click on an app's screen they opened
// in their own chat, or what a skills list reads for them. A turn's own servers are `turnMcp`'s (team-connections-host.ts).
// Security: only the person whose private chat it is, only while their connection and their access to the bot hold, and
// each request asks again (`holds`). The company's own sign-in for the same address is never attached.
import { audienceMember, type Audience } from "../audience.ts";
import type { McpServerSpec } from "../contracts.ts";
import { MCP_CALL_CHECK, type GuardedMcp } from "../bot-box/broker-mcp.ts";
import { isRemoteMcpServer, parseStoredMcpServer } from "../mcp-registry.ts";
import type { TeamConnectionsHost } from "./team-connections-host.ts";

type Bot = Parameters<TeamConnectionsHost["turnMcp"]>[0];

/** Why a screen or a list is closed to whoever asked: it is another person's, she disconnected it, or her access ended. */
export type PersonMcpRefusal = "not-yours" | "disconnected" | "no-access";
export interface HeldMcp {
  spec: McpServerSpec;
  person: string;
  /** Asked before each request made with `spec`. */
  holds(): boolean;
}

export interface PersonMcpDeps {
  connections: Pick<TeamConnectionsHost, "personMcp" | "scopes" | "serves" | "ownTargets" | "people" | "turnMcp" | "turnPerson">;
  audienceOf(threadId: string): Audience;
  /** A server as config.json holds it. */
  stored(name: string): unknown;
  /** Her own bot or DmzBot, and no one else may use it: not another person, a department or a room. */
  onlyHers(person: string, botId: string): boolean;
  /** The servers this bot has now (the company's list for it, as a turn would mount it). */
  mounted(bot: Bot): Record<string, unknown>;
  /** Whether the person still holds the permission to have connections of their own. */
  mayConnect(person: string): boolean;
}

export function createPersonMcp(deps: PersonMcpDeps) {
  const { connections } = deps;
  const own = (name: string) => connections.personMcp().includes(name);

  /** What she would send now: the sign-in she holds, else her key, at the address each is pinned to. */
  const credential = (person: string, name: string) => {
    const parsed = parseStoredMcpServer(name, deps.stored(name));
    if (!parsed.ok || !isRemoteMcpServer(parsed.server)) return null;
    const at = connections.ownTargets(name, parsed.server.url);
    const manager = connections.people.oauth(person);
    const signedIn = at.signIn !== null && manager.authState(name, at.signIn) === "signed-in";
    const key = signedIn ? null : connections.people.key(person, name, at.key);
    return { server: parsed.server, at, signedIn, key, manager };
  };

  return {
    isOwn: own,

    /** The server as a turn of hers was given it, with its own check; null when this turn has none. */
    async forTurn(bot: Bot, threadId: string, generation: string, name: string): Promise<HeldMcp | null> {
      const person = connections.turnPerson(threadId, generation, bot.id);
      const spec = person && own(name) ? (await connections.turnMcp(bot, threadId, generation))[name] : undefined;
      const check = (spec as GuardedMcp | undefined)?.[MCP_CALL_CHECK];
      return person && spec && check ? { spec, person, holds: check } : null;
    },

    /** The server for `person`, who is looking at an app of their own chat or reading its skills. */
    async forViewer(bot: Bot, threadId: string, person: string | null, name: string): Promise<HeldMcp | { refused: PersonMcpRefusal }> {
      const owner = audienceMember(deps.audienceOf(threadId));
      if (!person || !owner || owner !== person) return { refused: "not-yours" };
      const hers = () => own(name) && Object.hasOwn(deps.mounted(bot), name) && deps.mayConnect(person) && connections.scopes.scope("mcp", name) === "person" && connections.serves(person, bot.id);
      if (!hers()) return { refused: "no-access" };
      const held = credential(person, name);
      if (!held || !(held.signedIn || held.key)) return { refused: "disconnected" };
      const token = held.signedIn ? await held.manager.accessToken(name, held.at.signIn!) : null;
      if (held.signedIn && !token) return { refused: "disconnected" };
      const header = token ? { Authorization: `Bearer ${token}` } : { [held.key!.header]: held.key!.value };
      const spec: McpServerSpec = { ...(held.server.type === "sse" ? { type: "sse" as const } : { type: "http" as const }), url: held.signedIn ? held.at.signIn! : held.at.key, headers: header };
      const sent = held.signedIn ? "sign-in" : JSON.stringify(header);
      const holds = () => {
        const owner = audienceMember(deps.audienceOf(threadId));
        const now = credential(person, name);
        return owner === person && hers() && now !== null && now.signedIn === held.signedIn
          && (now.signedIn ? now.at.signIn === held.at.signIn : now.key !== null && now.at.key === held.at.key && JSON.stringify({ [now.key.header]: now.key.value }) === sent);
      };
      return { spec, person, holds };
    },

    onlyHers: deps.onlyHers,
  };
}

export type PersonMcp = ReturnType<typeof createPersonMcp>;
