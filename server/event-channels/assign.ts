// Which bot of a group gets a notice. A subject stays with its bot until it ends, unless that bot can no longer answer;
// a new one goes to a bot that is free now, and with none it waits, sealed, in the channel's file.
import type { batchRows } from "./batches.ts";
import type { Channel } from "./channels.ts";
import type { SubjectConversations } from "./conversations.ts";
import { pickBot } from "./distribute.ts";
import type { memberRows } from "./member-rows.ts";
import type { subjectRows } from "./subjects.ts";

/** `off`: it cannot answer at all, being gone, paused, out of the author's reach or without what the flow needs. */
export type BotNow = "free" | "busy" | "off";
export interface ChannelGroups {
  /** The bots in this slot now; null when it is one bot's alone, and nothing is chosen. */
  members(channel: Channel, slot: string): readonly string[] | null;
  now(bot: string, channel: Channel, slot: string): BotNow;
  /** One bot alone in the slot, and the person paused it: its notices wait, as a group's do. */
  paused?(channel: Channel, slot: string): boolean;
}
export interface Joined { channel: string; slot: string; bots: string[] }

interface AssignRows {
  batches: Pick<ReturnType<typeof batchRows>, "working" | "unassigned">;
  subjects: Pick<ReturnType<typeof subjectRows>, "place" | "placed" | "open">;
  members: ReturnType<typeof memberRows>;
  conversations: Pick<SubjectConversations, "current">;
}

/** For one pass, in one transaction: a bot is asked about once, and one that was just given a notice is not free. */
export function assigning({ batches, subjects, members, conversations }: AssignRows, groups: ChannelGroups, at: number) {
  const teams = new Map<string, readonly string[] | null>(), states = new Map<string, BotNow>(), joined: Joined[] = [];
  let working: Set<string> | null = null;

  function now(bot: string, channel: Channel, slot: string): BotNow {
    const key = JSON.stringify([bot, channel.id, slot]), state = states.get(key) ?? groups.now(bot, channel, slot);
    states.set(key, state);
    return state;
  }
  /** Who is in the slot now, null for one bot alone. A team that grew is noticed here. */
  function team(channel: Channel, slot: string): readonly string[] | null {
    const key = JSON.stringify([channel.id, slot]), known = teams.get(key);
    if (known !== undefined) return known;
    const found = groups.members(channel, slot), filling = channel.slots[slot];
    if (found && filling && !("bots" in filling)) {
      const bots = members.meet(channel.id, slot, found, (bot) => now(bot, channel, slot) !== "off");
      if (bots.length) joined.push({ channel: channel.id, slot, bots });
    }
    teams.set(key, found);
    return found;
  }
  /** The bot that goes on with a subject. One that left the group does, but not into another group. */
  function holder(channel: Channel, slot: string, subject: string | null): string | null {
    const talks = subject === null ? null : conversations.current(channel.id, subject);
    // One that began when the slot was one bot's was given to nobody: whom it talks to has it.
    const had = subject === null ? null : subjects.placed(channel.id, subject) ?? (talks && { bot: talks.bot, slot: null });
    return had && (had.slot === slot || team(channel, slot)?.includes(had.bot)) && now(had.bot, channel, slot) !== "off" ? had.bot : null;
  }

  /** Those of the group that could take a new subject now. */
  function free(channel: Channel, slot: string): string[] {
    working ??= new Set(batches.working());
    return (team(channel, slot) ?? []).filter((bot) => !working!.has(bot) && now(bot, channel, slot) === "free");
  }

  return {
    joined, team, holder,
    /** Whether a new subject would take a bot from one that already waits in this slot. */
    jumps: (channel: Channel, slot: string, subject: string | null): boolean =>
      batches.unassigned(channel.id, slot) > 0 && holder(channel, slot, subject) === null && free(channel, slot).length > 0,
    /** The bot for a notice, or null when every one of the group is busy. Ask only where `team` is not null. */
    choose(channel: Channel, slot: string, subject: string | null, how: string): string | null {
      const same = holder(channel, slot, subject);
      let bot = same;
      if (same === null) {
        const able = free(channel, slot);
        if (!able.length) return null;
        const open = subjects.open(channel.id), last = members.of(channel.id, slot);
        bot = pickBot(how, able.map((id) => ({ id, free: true, open: open.get(id) ?? 0, lastAt: last.get(id) ?? null })));
      }
      if (bot === null) return null;
      working?.add(bot);
      if (same === null) members.gave(channel.id, slot, bot, at);
      if (subject !== null) subjects.place(channel.id, subject, { bot, slot });
      return bot;
    },
  };
}
