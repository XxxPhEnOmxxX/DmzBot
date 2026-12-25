// The polls of the entry channels on this server: what a call reaches, and as whom. Security: a call goes through the doors
// of the bot in the slot its flow names, as a routine's script does; its author is checked right before each round, and an
// app's tool that does more than read is refused here too, since a program may work out its name as it runs.
import type { ChannelQueried } from "../../shared/event-channel-view.ts";
import type { AutomationPause } from "../../shared/routines.ts";
import { CURSOR, filled, MAX_POLL_BYTES, POLL_TIMEOUT_MS, type PollCaller, type PollGiven, createPollRunner, type PollRunnerOptions } from "../event-channels/poll-run.ts";
import { PollFailed } from "../event-channels/poll-failed.ts";
import { createPoller, type PollerOptions } from "../event-channels/poll.ts";
import { createPollQueries } from "../event-channels/poll-queries.ts";
import { type TriedContent, tryPoll } from "../event-channels/poll-try.ts";
import type { Channel } from "../event-channels/channels.ts";
import { appToolProblem, mcpToolProblem } from "../event-channels/read-only.ts";
import { mcpToolOf, pollBotOf, type PollContent } from "../event-channels/poll-call.ts";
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

/** What a poll reaches on this server: what a routine's script of that bot would, with room for a whole list, and the
 * internal addresses released for polling. */
export const channelPollTools = (host: RoutineScriptHost): ChannelPollDeps["tools"] => createRoutineScriptTools({ ...routineScriptTools(host), appBytes: MAX_POLL_BYTES, released: "poll" });

/** Headers by which some servers take a GET for another method. */
const OTHER_METHOD = new Set(["x-http-method-override", "x-http-method", "x-method-override"]);
const onlyLooks = ({ method, headers, body }: Parameters<ScriptTools["fetch"]>[0]): boolean =>
  ["GET", "HEAD"].includes(method.toUpperCase()) && body === undefined && !Object.keys(headers).some((name) => OTHER_METHOD.has(name.trim().toLowerCase()));

const reads = (value: unknown): { ok: true; value: unknown } => ({ ok: true, value });

export function createChannelPolls({ channels, tools, mcp, check, http, now = Date.now, stored, failed, skipped }: ChannelPollDeps) {
  function botOf(content: PollContent): string {
    const bot = pollBotOf(content);
    if (!bot) throw new PollFailed("no-bot");
    return bot;
  }
  function doors({ channel, content }: PollGiven): ScriptTools {
    const own = tools({ id: channel, botId: botOf(content) });
    return {
      ...own,
      async app(input) {
        const problem = appToolProblem(input.tool, input.app);
        if (problem) throw new Error(problem);
        return own.app(input);
      },
    };
  }

  /** Security: held at the doors, since a program may work out what it asks for as it runs, and `refused` says so even
   * when the program hid it. A body goes with no method: a server may act on one whatever the method says. */
  function onlyLooking(own: ScriptTools): { tools: ScriptTools; refused(): boolean } {
    let refused = false;
    const refuse = async (): Promise<never> => { refused = true; throw new Error("This script may only read while it is being tried."); };
    return {
      refused: () => refused,
      tools: {
        ...own, shell: refuse, browser: refuse, fetch: (input) => (onlyLooks(input) ? own.fetch(input) : refuse()),
        app: (input) => (appToolProblem(input.tool, input.app) ? refuse() : own.app(input)),
      },
    };
  }

  const app: PollCaller = async (call, given, signal) => {
    if (given.readOnly === true && appToolProblem(call.tool as string, call.app as string)) throw new PollFailed("only-reads");
    const own = doors(given), { cursor } = given;
    try {
      return { pages: [await own.app({ app: call.app as string, tool: call.tool as string, args: filled(call.args ?? {}, { [CURSOR]: cursor }) as Record<string, unknown>, signal })] };
    } catch (error) {
      throw new PollFailed((error as { tooLarge?: unknown } | null)?.tooLarge === true ? "too-large" : "call-refused");
    } finally { own.close?.(); }
  };

  const server: PollCaller = async (call, { channel, content, cursor, readOnly }, signal) => {
    if (readOnly === true && mcpToolProblem(call.tool as string)) throw new PollFailed("only-reads");
    return { pages: [await mcp.ask(channel, botOf(content), call, cursor, signal)] };
  };

  const script: PollCaller = async (call, given) => {
    const { cursor, state } = given;
    const code = call.code as string, scan = scanScript(code), args = jsonWithin(filled(call.args ?? {}, { [CURSOR]: cursor }), SCRIPT_STATE_BYTES, "args");
    if (!scan.ok || !args.ok) throw new PollFailed("script-failed");
    const own = doors(given), looking = given.readOnly === true ? onlyLooking(own) : null;
    // Its own limit comes after the round's, which says what happened; it is what ends the thread. The run closes its tools.
    const outcome = await runProgram({ code, args: args.value, uses: scan.uses, state, now: now(), runs: 0, tools: looking?.tools ?? own, timeoutMs: (http?.timeoutMs ?? POLL_TIMEOUT_MS) + 1_000 }, reads);
    if (looking?.refused()) throw new PollFailed("only-reads");
    if (!outcome.ok) throw new PollFailed("script-failed");
    const { value } = outcome, left = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as { state?: unknown }).state : undefined;
    if (left === undefined) return { pages: [value] };
    const kept = jsonWithin(left, SCRIPT_STATE_BYTES, "state");
    if (!kept.ok) throw new PollFailed("too-large");
    return { pages: [value], state: kept.value };
  };

  const runner = createPollRunner({ ...http, calls: { app, mcp: server, script } });
  const alone = createPollQueries({ now });
  const poller = createPoller(channels, runner, {
    now, apart(content) { const tool = mcpToolOf(content); return tool !== null && mcp.starts(tool.bot, tool.server); },
    allowed: (id) => check(id) === undefined, ...(stored ? { stored } : {}), ...(failed ? { failed } : {}), ...(skipped ? { skipped } : {}),
  });
  return {
    ...poller, runner,
    /** What the system answers to this content, saved or not: nothing of it is kept. */
    query: (channel: Channel, content: TriedContent): Promise<ChannelQueried> => alone(channel.id, async () => await poller.beside(content, () => tryPoll(channel, content, runner, { now: now(), secret: (name, origin) => channels.callSecret(channel.id, name, origin) })) ?? { is: "wait", why: "busy" }),
  };
}
