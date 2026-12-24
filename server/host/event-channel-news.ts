// What the author of an entry channel hears in their Inbox about what the channel could not do by itself. Security
// invariant: the names of the channel, the bot and a tool, and counts; nothing an event brought.
import { serverLine } from "../server-lines.ts";
import type { ChannelNews } from "./event-channel-wake.ts";

const HOUR_MS = 3_600_000;
/** One limit is told once in each of these, with all it held since. */
const HELD_EVERY = { "per-minute": HOUR_MS, "per-day": 24 * HOUR_MS, "per-subject": 24 * HOUR_MS, inside: 24 * HOUR_MS } as const;
const HELD_LINE = { "per-minute": "server.eventChannels.heldMinute", "per-day": "server.eventChannels.heldDay", "per-subject": "server.eventChannels.heldSubject", inside: "server.eventChannels.heldInside" } as const;

interface Told { text: string; /** The bot it is about; the app itself without one. */ bot?: string }

export interface ChannelNewsDeps {
  channel(id: string): { name: string; author: string } | null;
  botName(id: string): string | null;
  isActive(person: string): boolean;
  language(person: string): string | undefined;
  deliver(to: string, delivery: { kind: "message"; from: { name: string; botId?: string }; text: string; title: string; notify: "incident" }): unknown;
}

export function createChannelNews({ channel, botName, isActive, language, deliver }: ChannelNewsDeps): (news: ChannelNews) => void {
  const limits = new Map<string, { at: number; since: number }>();
  /** One notice of a channel and reason in each `every`: how many to tell of now, with those kept back since the last,
   * or null while that one is recent. A restart forgets, so one may come early. */
  function spaced(channelId: string, reason: string, every: number, count = 1): number | null {
    const key = `${channelId} ${reason}`, last = limits.get(key), now = Date.now();
    if (last && now - last.at < every) { last.since += count; return null; }
    limits.set(key, { at: now, since: 0 });
    return (last?.since ?? 0) + count;
  }

  const lines: { [Type in ChannelNews["type"]]: (news: Extract<ChannelNews, { type: Type }>, tongue: string | undefined) => Told | null } = {
    held(news, tongue) {
      const count = spaced(news.channel, news.why, HELD_EVERY[news.why], news.count);
      return count === null ? null : { text: serverLine(tongue, HELD_LINE[news.why], { count }) };
    },
    missed: ({ woken, left }, tongue) => ({
      text: [...(woken ? [serverLine(tongue, "server.eventChannels.missedWoken", { count: woken })] : []), ...(left ? [serverLine(tongue, "server.eventChannels.missedLeft", { count: left })] : [])].join(" "),
    }),
    waiting({ channel: id, count }, tongue) {
      // Those kept back wait still, so they are in the next count.
      return spaced(id, "waiting", HOUR_MS, 0) === null ? null : { text: serverLine(tongue, "server.eventChannels.waiting", { count }) };
    },
    crowded(news, tongue) {
      const count = spaced(news.channel, "crowded", HOUR_MS, news.count);
      return count === null ? null : { text: serverLine(tongue, "server.eventChannels.crowded", { count }) };
    },
    joined({ slot, bots }, tongue) {
      const names = bots.flatMap((id) => botName(id) ?? []);
      return names.length ? { text: serverLine(tongue, "server.eventChannels.joined", { slot, bots: names.join(", ") }) } : null;
    },
    // One that pauses it is always told: nothing is asked again until a person turns it on.
    "poll-failing": ({ channel: id, why, paused }, tongue) => {
      if (paused) return { text: serverLine(tongue, why === "denied" ? "server.eventChannels.pollDenied" : "server.eventChannels.pollPaused") };
      return spaced(id, `poll-failing ${why}`, 24 * HOUR_MS) === null ? null : { text: serverLine(tongue, "server.eventChannels.pollFailing") };
    },
    "poll-late": ({ channel: id, rounds }, tongue) => {
      const count = spaced(id, "poll-late", 24 * HOUR_MS, rounds);
      return count === null ? null : { text: serverLine(tongue, "server.eventChannels.pollLate", { count }) };
    },
    taken: (_news, tongue) => ({ text: serverLine(tongue, "server.eventChannels.taken") }),
    "not-ready": (_news, tongue) => ({ text: serverLine(tongue, "server.eventChannels.notReady") }),
    failed({ channel: id, bot }, tongue) {
      const name = botName(bot), count = name === null ? null : spaced(id, "failed", 24 * HOUR_MS);
      return count === null ? null : { text: serverLine(tongue, "server.eventChannels.failed", { bot: name!, count }), bot };
    },
    unanswered({ bot }, tongue) {
      const name = botName(bot);
      return name === null ? null : { text: serverLine(tongue, "server.eventChannels.unanswered", { bot: name }), bot };
    },
    stalled({ bot, tool }, tongue) {
      const name = botName(bot);
      return name === null ? null : { text: tool === undefined ? serverLine(tongue, "server.eventChannels.stalled", { bot: name }) : serverLine(tongue, "server.eventChannels.stalledTool", { bot: name, tool }), bot };
    },
  };

  return (news) => {
    try {
      const about = channel(news.channel), to = news.type === "taken" ? news.previous : about?.author;
      if (!about || !to || !isActive(to)) return;
      const tongue = language(to), told = (lines[news.type] as (one: ChannelNews, tongue: string | undefined) => Told | null)(news, tongue);
      if (!told?.text) return;
      const from = told.bot === undefined ? { name: "DmzBot" } : { name: botName(told.bot) ?? "DmzBot", botId: told.bot };
      deliver(to, { kind: "message", from, text: `${about.name}: ${told.text}`, title: serverLine(tongue, "server.eventChannels.title", { name: about.name }), notify: "incident" });
    } catch (error) {
      console.error(`event channels: could not tell the author of ${news.channel} (${error instanceof Error ? error.name : "error"})`);
    }
  };
}
