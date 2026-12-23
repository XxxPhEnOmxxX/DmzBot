// The polls of the entry channels on this server: what a call reaches, and as whom. Security: a call goes through the doors
// of the bot in the slot its flow names, as a routine's script does; its author is checked right before each round, and an
// app's tool that does more than read is refused here too, since a program may work out its name as it runs.
import type { AutomationPause } from "../../shared/routines.ts";
import { CURSOR, filled, MAX_POLL_BYTES, POLL_TIMEOUT_MS, type PollCaller, createPollRunner, type PollRunnerOptions } from "../event-channels/poll-run.ts";
import { PollFailed } from "../event-channels/poll-failed.ts";
import { createPoller, type PollerOptions } from "../event-channels/poll.ts";
import { appToolProblem } from "../event-channels/read-only.ts";
import { mcpToolOf, pollBotOf } from "../event-channels/poll-call.ts";
import type { EventChannels } from "../event-channels/store.ts";
import { jsonWithin, scanScript, SCRIPT_STATE_BYTES, type ScriptTools } from "../routine-script.ts";
import { runProgram } from "../routine-script-runner.ts";
import type { ChannelMcp } from "./event-channel-mcp.ts";
import { type RoutineScriptHost, routineScriptTools } from "./routine-script-host.ts";
import { createRoutineScriptTools } from "./routine-script-tools.ts";

export interface ChannelPollDeps extends Pick<PollerOptions, "stored" | "failed" | "skipped"> {
  channels: EventChannels;
  /** What one round of a channel reaches, as this bot; `close` ends it. */
  tools(who: { id: string; botId: string }): ScriptTools;
  mcp: Pick<ChannelMcp, "ask" | "starts">;
  /** Why the channel's author may not run it. */
  check(channel: string): AutomationPause | undefined;
  http?: Omit<PollRunnerOptions, "calls">;
  now?(): number;
}

/** What a poll reaches on this server: what a routine's script of that bot would, with room for a whole list. */
export const channelPollTools = (host: RoutineScriptHost): ChannelPollDeps["tools"] => createRoutineScriptTools({ ...routineScriptTools(host), appBytes: MAX_POLL_BYTES });

const reads = (value: unknown): { ok: true; value: unknown } => ({ ok: true, value });

export function createChannelPolls({ channels, tools, mcp, check, http, now = Date.now, stored, failed, skipped }: ChannelPollDeps) {
  function botOf(id: string): string {
    const channel = channels.get(id), bot = channel && pollBotOf(channel);
    if (!bot) throw new PollFailed("no-bot");
    return bot;
  }
  function doors(id: string): ScriptTools {
    const own = tools({ id, botId: botOf(id) });
    return {
      ...own,
      async app(input) {
        const problem = appToolProblem(input.tool, input.app);
        if (problem) throw new Error(problem);
        return own.app(input);
      },
    };
  }

  const app: PollCaller = async (call, { channel, cursor }, signal) => {
    const own = doors(channel);
    try {
      return { pages: [await own.app({ app: call.app as string, tool: call.tool as string, args: filled(call.args ?? {}, { [CURSOR]: cursor }) as Record<string, unknown>, signal })] };
    } catch (error) {
      throw new PollFailed((error as { tooLarge?: unknown } | null)?.tooLarge === true ? "too-large" : "call-refused");
    } finally { own.close?.(); }
  };

  const server: PollCaller = async (call, { channel, cursor }, signal) => ({ pages: [await mcp.ask(channel, botOf(channel), call, cursor, signal)] });

  const script: PollCaller = async (call, { channel, cursor, state }) => {
    const code = call.code as string, scan = scanScript(code), args = jsonWithin(filled(call.args ?? {}, { [CURSOR]: cursor }), SCRIPT_STATE_BYTES, "args");
    if (!scan.ok || !args.ok) throw new PollFailed("script-failed");
    // Its own limit comes after the round's, which says what happened; it is what ends the thread. The run closes its tools.
    const outcome = await runProgram({ code, args: args.value, uses: scan.uses, state, now: now(), runs: 0, tools: doors(channel), timeoutMs: (http?.timeoutMs ?? POLL_TIMEOUT_MS) + 1_000 }, reads);
    if (!outcome.ok) throw new PollFailed("script-failed");
    const { value } = outcome, left = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as { state?: unknown }).state : undefined;
    if (left === undefined) return { pages: [value] };
    const kept = jsonWithin(left, SCRIPT_STATE_BYTES, "state");
    if (!kept.ok) throw new PollFailed("too-large");
    return { pages: [value], state: kept.value };
  };

  return createPoller(channels, createPollRunner({ ...http, calls: { app, mcp: server, script } }), {
    now, apart(id) { const channel = channels.get(id), tool = channel && mcpToolOf(channel); return Boolean(tool && mcp.starts(tool.bot, tool.server)); },
    allowed: (id) => check(id) === undefined, ...(stored ? { stored } : {}), ...(failed ? { failed } : {}), ...(skipped ? { skipped } : {}),
  });
}
