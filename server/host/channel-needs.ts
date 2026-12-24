// Whether a bot may use, without stopping to ask, what an entry channel says it needs. It only answers: nothing here
// grants a tool. A need names a connection, not a tool, so one tool of it that is always allowed is enough.
import type { ApprovalMode } from "../../shared/approval-mode.ts";
import { canUseMcpServer, type ToolScope } from "../../shared/tool-scope.ts";
import { providerResolvedToolAllowKey } from "../provider-tool-allow.ts";
import type { NeedState } from "./event-channel-readiness.ts";

const CONNECTION = /^mcp:([\w.-]+)$/;

type NeedingBot = { alwaysAllow?: readonly string[]; modelSelection: { instanceId: string }; toolScope?: ToolScope };

export interface ChannelNeedsDeps<Bot extends NeedingBot> {
  bot(id: string): Bot | null | undefined;
  /** The connections the bot's turns have, as a saved permission names them; one whose key a turn has yet to read counts. */
  servers(bot: Bot): Record<string, unknown>;
  /** Those of them that each person connects. Nobody is behind a channel's turn, so it has none of these. */
  ownOf(bot: Bot): readonly string[];
  /** How freely its turns act. */
  mode(bot: Bot): ApprovalMode;
}

export function createChannelNeeds<Bot extends NeedingBot>({ bot, servers, ownOf, mode }: ChannelNeedsDeps<Bot>) {
  return (botId: string, need: string): NeedState => {
    const found = bot(botId), server = CONNECTION.exec(need)?.[1];
    if (!found || server === undefined) return "missing";
    const mounted = servers(found);
    if (!Object.hasOwn(mounted, server) || ownOf(found).includes(server) || !canUseMcpServer(found.toolScope, server)) return "missing";
    const level = mode(found);
    if (level === "full") return "by-trust";
    // Its provider's own review answers, not a person.
    if (level === "auto") return "allowed";
    const { instanceId } = found.modelSelection, start = `provider-tool:${instanceId}:${server}:`;
    const always = found.alwaysAllow?.some((key) => {
      const tool = key.startsWith(start) ? key.slice(start.length, key.lastIndexOf(":")) : "";
      return tool !== "" && providerResolvedToolAllowKey(instanceId, { server, tool }, `mcp__${server}__${tool}`, mounted[server]) === key;
    });
    return always ? "allowed" : "asks";
  };
}
