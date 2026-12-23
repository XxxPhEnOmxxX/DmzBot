// The polls of the entry channels on this server: what a call reaches, and as whom. Security: a call goes through the doors
// of the bot in the slot its flow names, as a routine's script does; its author is checked right before each round, and an
// app's tool that does more than read is refused here too, since a program may work out its name as it runs.
import type { ChannelQueried } from "../../shared/event-channel-view.ts";
import type { AutomationPause } from "../../shared/routines.ts";
import { CURSOR, filled, MAX_POLL_BYTES, POLL_TIMEOUT_MS, type PollCaller, createPollRunner, type PollRunnerOptions } from "../event-channels/poll-run.ts";
import { PollFailed } from "../event-channels/poll-failed.ts";
import { createPoller, type PollerOptions } from "../event-channels/poll.ts";
import { createPollQueries } from "../event-channels/poll-queries.ts";
import { type TriedContent, tryPoll } from "../event-channels/poll-try.ts";
import { appToolProblem } from "../event-channels/read-only.ts";
import type { Channel } from "../event-channels/channels.ts";
import type { EventChannels } from "../event-channels/store.ts";
import { jsonWithin, scanScript, SCRIPT_STATE_BYTES, type ScriptTools } from "../routine-script.ts";
import { runProgram } from "../routine-script-runner.ts";
import { type RoutineScriptHost, routineScriptTools } from "./routine-script-host.ts";
import { createRoutineScriptTools } from "./routine-script-tools.ts";

export interface ChannelPollDeps extends Pick<PollerOptions, "stored" | "failed" | "skipped"> {
  channels: EventChannels;
  /** What one round of a channel reaches, as this bot; `close` ends it. */
  tools(who: { id: string; botId: string }): ScriptTools;
  /** Why the channel's author may not run it. */
  check(channel: string): AutomationPause | undefined;
  http?: Omit<PollRunnerOptions, "calls">;
  now?(): number;
}

/** What a poll reaches on this server: what a routine's script of that bot would, with room for a whole list. */
export const channelPollTools = (host: RoutineScriptHost): ChannelPollDeps["tools"] => createRoutineScriptTools({ ...routineScriptTools(host), appBytes: MAX_POLL_BYTES });

const reads = (value: unknown): { ok: true; value: unknown } => ({ ok: true, value });

export function createChannelPolls({ channels, tools, check, http, now = Date.now, stored, failed, skipped }: ChannelPollDeps) {
  function doors(id: string): ScriptTools {
    const channel = channels.get(id), poll = channel?.flow.nodes.find((node) => node.poll !== undefined)?.poll as { as: string } | undefined;
    const filling = poll && channel?.slots[poll.as];
    if (!filling || !("bots" in filling) || filling.bots.length !== 1) throw new PollFailed("no-bot");
    const own = tools({ id, botId: filling.bots[0]! });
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

  const runner = createPollRunner({ ...http, calls: { app, script } }), alone = createPollQueries({ now });
  const poller = createPoller(channels, runner, { now, allowed: (id) => check(id) === undefined, ...(stored ? { stored } : {}), ...(failed ? { failed } : {}), ...(skipped ? { skipped } : {}) });
  return {
    ...poller,
    /** What the system answers to this content, saved or not: nothing of it is kept. */
    query: (channel: Channel, content: TriedContent): Promise<ChannelQueried> => alone(channel.id, async () => await poller.beside(content.flow, () => tryPoll(channel, content, runner, { now: now(), secret: (name, origin) => channels.callSecret(channel.id, name, origin) })) ?? { is: "wait", why: "busy" }),
  };
}
