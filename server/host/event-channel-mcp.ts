// A poll's call to an MCP server of its bot, which no turn makes. Security: only what the bot could use by itself, by
// Full access or a saved "Always allow", and only a tool whose own name reads; what the server says of its tool can
// refuse it and never allow it. No person's own connection is used, and no word a server says leaves here but the items.
import { modelVisible } from "../mcp-app-observer.ts";
import { McpHttpError } from "../mcp-http.ts";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import type { ChatAppsMcp } from "../chat-apps-mcp.ts";
import { contentText } from "../connector-gate.ts";
import type { DecisionRow } from "../decision-log.ts";
import { PollFailed } from "../event-channels/poll-failed.ts";
import { CURSOR, failureOf, filled, MAX_POLL_BYTES, type PollCall } from "../event-channels/poll-run.ts";
import { mcpToolProblem, saysItChanges } from "../event-channels/read-only.ts";
import type { BotRecord } from "../store.ts";
import type { NeedState } from "./event-channel-readiness.ts";

export interface ChannelMcpDeps {
  bot(id: string): BotRecord | null | undefined;
  /** The servers a turn of the bot has, as a saved permission names them. */
  servers(bot: BotRecord): Record<string, unknown>;
  /** Those of them that each person connects. */
  ownOf(bot: BotRecord): readonly string[];
  full(bot: BotRecord): boolean;
  /** Whether "Always allow" was saved for the tool. */
  saved(bot: BotRecord, server: string, tool: string): boolean;
  /** What a turn does first: a key kept in a linked manager is read. */
  prepare(bot: BotRecord): Promise<void>;
  open: ChatAppsMcp["openServerAlone"];
  decide(row: Omit<DecisionRow, "at">): void;
}

export interface ChannelMcp {
  /** Whether the bot may use the tool without asking. */
  state(botId: string, server: string, tool: string): NeedState;
  /** Whether asking it starts a program on this server. */
  starts(botId: string, server: string): boolean;
  /** One round's call, with a connection that ends with it. Throws PollFailed. */
  ask(channel: string, botId: string, call: PollCall, cursor: string | number | null, signal: AbortSignal): Promise<unknown>;
  /** A person turned the channel on with this tool, or gave it another while on. */
  taken(channel: string, botId: string, server: string, tool: string): void;
}

export function createChannelMcp({ bot, servers, ownOf, full, saved, prepare, open, decide }: ChannelMcpDeps): ChannelMcp {
  function state(botId: string, server: string, tool: string): NeedState {
    const found = bot(botId);
    if (!found || !Object.hasOwn(servers(found), server) || ownOf(found).includes(server)) return "missing";
    if (!canUseMcpServer(found.toolScope, server) || !allowsTool(found.toolScope, { kind: "mcp", server, name: tool })) return "missing";
    return full(found) ? "by-trust" : saved(found, server, tool) ? "allowed" : "asks";
  }

  /** Refusals, and the one yes: a round is not a row, since its channel's log already says how each went. */
  function row(channel: string, botId: string, server: string, tool: string, what: string, decision: DecisionRow["decision"]): void {
    const name = bot(botId)?.name;
    decide({ threadId: "", botId, ...(name ? { botName: name } : {}), tool, summary: `channel ${channel}: ${what} (mcp:${server})`.slice(0, 240), decision, source: "connector-scope", rule: `outside-turn:mcp:${server}` });
  }

  return {
    state,
    starts(botId, server) {
      const found = bot(botId), spec = found ? servers(found)[server] : undefined;
      return typeof spec === "object" && spec !== null && !("url" in spec);
    },
    taken: (channel, botId, server, tool) => { row(channel, botId, server, tool, "turned on with it", "auto-approved"); },
    async ask(channel, botId, call, cursor, signal) {
      const server = call.server as string, tool = call.tool as string;
      const refuse = (what: string): never => { row(channel, botId, server, tool, what, "auto-denied"); throw new PollFailed("call-refused"); };
      const allowed = () => {
        const now = state(botId, server, tool);
        if (now === "missing" || now === "asks") refuse(now === "asks" ? "the bot would ask first" : "not one of the bot's tools");
      };
      if (mcpToolProblem(tool)) refuse("does not only read");
      const found = bot(botId);
      if (!found) throw new PollFailed("no-bot");
      try {
        // Before the check: a server whose key was not read yet is not among the bot's.
        await prepare(found);
        allowed();
        const alone = open(found, server, signal);
        try {
          const opened = await alone.opened;
          if (!opened.ok) throw new PollFailed("denied");
          const listed = (await opened.server.tools(signal)).find(({ name }) => name === tool);
          if (!listed || !modelVisible(listed)) refuse("the server has no such tool");
          if (saysItChanges(listed!)) refuse("the server says it changes something");
          allowed();
          const answer = await opened.server.call(tool, filled(call.args ?? {}, { [CURSOR]: cursor }) as Record<string, unknown>, signal);
          if (!answer.ok || answer.body.isError === true) throw new PollFailed("call-refused");
          const { structuredContent } = answer.body, text = structuredContent === undefined ? contentText(answer.body) : JSON.stringify(structuredContent);
          if (Buffer.byteLength(text) > MAX_POLL_BYTES) throw new PollFailed("too-large");
          if (structuredContent !== undefined) return structuredContent;
          try { return JSON.parse(text) as unknown; } catch { throw new PollFailed("not-json"); }
        } finally { alone.close(); }
      } catch (error) {
        if (error instanceof McpHttpError && (error.status === 401 || error.status === 403)) throw new PollFailed("denied");
        throw failureOf(error, signal);
      }
    },
  };
}
