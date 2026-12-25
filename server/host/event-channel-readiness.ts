// What an entry channel lacks to be turned on, as codes: the screen and the bot's tool put them in words.
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import { atLeast } from "../../shared/bot-access.ts";
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import type { ChannelLack } from "../../shared/event-channel-view.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { callSecretOf, mcpToolOf } from "../event-channels/poll-call.ts";
import { optionAt } from "../event-channels/registry/graph.ts";
import { channelLists } from "../event-channels/registry/index.ts";
import { findEntry } from "../event-channels/registry/schema.ts";
import type { Channel, EventChannels } from "../event-channels/store.ts";

/** `by-trust`: allowed without asking only because the bot is trusted with it, which its author has to be able to give. */
export type NeedState = "allowed" | "by-trust" | "asks" | "missing";
/** `owner`: the person it belongs to, or null for the organization's. */
export interface ChannelBot { ready: boolean; owner: string | null }

export interface ReadinessDeps {
  channels: Pick<EventChannels, "secret" | "callSecret">;
  people: { permissionsOf(person: string): ReadonlySet<Permission> | null };
  level(person: string, botId: string): BotAccessLevel;
  bot(id: string): ChannelBot | null;
  need(botId: string, need: string): NeedState;
  /** The same of one tool of an MCP server. */
  tool(botId: string, server: string, tool: string): NeedState;
  /** Who is in a slot, as it is now. */
  members(filling: SlotFilling): readonly string[];
  /** The path of names of each group that is not archived, by its id. */
  units(): ReadonlyMap<string, string>;
  /** The person is responsible for the group or one above it. */
  respondsFor(person: string, unit: string): boolean;
}

type Asked = Pick<Channel, "id" | "flow" | "slots" | "unit">;

/** The slots the flow wakes, each with the tools a bot there must have. */
function slotNeeds({ flow }: Pick<Channel, "flow">): Map<string, Set<string>> {
  const slots = new Map<string, Set<string>>();
  for (const node of flow.nodes) {
    if (node.type !== "wake") continue;
    for (const { slot } of node.to as { slot: string }[]) slots.set(slot, new Set([...slots.get(slot) ?? [], ...(node.needs as string[] | undefined) ?? []]));
  }
  return slots;
}

export function createChannelReadiness({ channels, people, level, bot, need, tool, members, units, respondsFor }: ReadinessDeps) {
  const useLacks = (state: NeedState, at: { slot: string; bot: string }, one: string, trusts: boolean): ChannelLack[] =>
    (state === "missing" || state === "asks" ? [{ code: `need-${state}`, ...at, need: one }] : state === "by-trust" && !trusts ? [{ code: "author-lacks-trust", ...at, need: one }] : []);
  /** What keeps this bot from the subjects of a slot. */
  function botLacks(id: string, slot: string, needs: Iterable<string>, author: string, trusts: boolean): ChannelLack[] {
    const found = bot(id), at = { slot, bot: id };
    if (!found?.ready) return [{ code: "bot-off", ...at }];
    const lacks: ChannelLack[] = [];
    if (found.owner !== null) lacks.push({ code: "bot-personal", ...at });
    if (!atLeast(level(author, id), "chat")) lacks.push({ code: "author-lacks-access", ...at });
    for (const one of needs) lacks.push(...useLacks(need(id, one), at, one, trusts));
    return lacks;
  }
  const trusts = (author: string) => people.permissionsOf(author)?.has("bots.trust") === true;
  /** What a channel of a group lacks of it: the group itself, or an author who may still answer for it. */
  const ownerLacks = ({ unit }: Asked, author: string): ChannelLack[] => {
    if (unit === undefined) return [];
    if (!units().has(unit)) return [{ code: "owner-gone" }];
    return people.permissionsOf(author)?.has("bots.manage") === true || respondsFor(author, unit) ? [] : [{ code: "author-lacks-group" }];
  };
  /** For each slot, what each of its bots lacks. */
  const bySlot = (channel: Asked, author: string, needed: ReadonlyMap<string, Iterable<string>> = slotNeeds(channel)) => {
    const trust = trusts(author);
    return [...needed].map(([slot, needs]) => {
      const filling = channel.slots[slot];
      return { slot, bots: (!filling ? [] : "bots" in filling ? filling.bots : members(filling)).map((id) => botLacks(id, slot, needs, author, trust)) };
    });
  };

  return {
    ownerLacks,
    /** `channel`: as it is, or as a change would leave it. `author`: who would answer for it from now on. Empty: it may be
     * turned on, which takes one bot of each group. Only watching wakes nobody, so of its bots only the one it asks its
     * system as matters, and that one is always a bot alone. */
    lacks(channel: Asked, author: string, to: "on" | "watching" = "on"): ChannelLack[] {
      const held = people.permissionsOf(author);
      const lacks: ChannelLack[] = ownerLacks(channel, author);
      const source = channel.flow.nodes.find((node) => node.type === "source")!, needs = new Map<string, Iterable<string>>();
      let asker: string | null = null;
      if (findEntry(channelLists, "sources", source.mode as string)?.asks) {
        const secret = callSecretOf(channel.flow);
        if (secret && channels.callSecret(channel.id, secret.name, secret.origin) === null) lacks.push({ code: "no-call-secret" });
        needs.set(asker = optionAt(source, "poll.as") as string, []);
      } else if (channels.secret(channel.id, "secret") === null) lacks.push({ code: "no-secret" });
      if (!held) lacks.push({ code: "author-inactive" });
      else if (!held.has("webhooks.create")) lacks.push({ code: "author-lacks-permission" });

      if (to === "on") for (const [slot, asked] of slotNeeds(channel)) needs.set(slot, asked);
      for (const { slot, bots } of bySlot(channel, author, needs)) {
        const filling = channel.slots[slot];
        if (slot === asker && filling && (!("bots" in filling) || filling.bots.length > 1)) lacks.push({ code: "slot-group", slot });
        else if (!bots.length) lacks.push({ code: "slot-empty", slot });
        else {
          if (bots.every((one) => one.length)) lacks.push(...bots.flat());
          const called = slot === asker ? mcpToolOf(channel) : null;
          if (called && bot(called.bot)?.ready) lacks.push(...useLacks(tool(called.bot, called.server, called.tool), { slot, bot: called.bot }, `mcp:${called.server}:${called.tool}`, trusts(author)));
        }
      }
      return lacks;
    },
    /** The bots of a group that get no subject while another does, and why. */
    leftOut: (channel: Asked, author: string): ChannelLack[] =>
      bySlot(channel, author).flatMap(({ bots }) => (bots.some((one) => !one.length) ? bots.flat() : [])),
    /** Whether this bot may have the subjects of a slot, in the name of the channel's author. */
    takes: (id: string, channel: Asked & Pick<Channel, "author">, slot: string): boolean =>
      !botLacks(id, slot, slotNeeds(channel).get(slot) ?? [], channel.author, trusts(channel.author)).length,
  };
}
