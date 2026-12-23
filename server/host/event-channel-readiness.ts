// What an entry channel lacks to be turned on, as codes: the screen and the bot's tool put them in words.
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import { atLeast } from "../../shared/bot-access.ts";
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
}

export function createChannelReadiness({ channels, people, level, bot, need, tool }: ReadinessDeps) {
  /** `channel`: as it is, or as a change would leave it. `author`: who would answer for it from now on. Empty: it may be turned on. Only watching wakes nobody, so of its
   * bots only the one it asks its system as matters. */
  return (channel: Pick<Channel, "id" | "flow" | "slots">, author: string, to: "on" | "watching" = "on"): ChannelLack[] => {
    const held = people.permissionsOf(author);
    const lacks: ChannelLack[] = [];
    const source = channel.flow.nodes.find((node) => node.type === "source")!, slots = new Map<string, Set<string>>();
    let asks: string | null = null;
    if (findEntry(channelLists, "sources", source.mode as string)?.asks) {
      const secret = callSecretOf(channel.flow);
      if (secret && channels.callSecret(channel.id, secret.name, secret.origin) === null) lacks.push({ code: "no-call-secret" });
      asks = optionAt(source, "poll.as") as string;
      slots.set(asks, new Set());
    } else if (channels.secret(channel.id, "secret") === null) lacks.push({ code: "no-secret" });
    if (!held) lacks.push({ code: "author-inactive" });
    else if (!held.has("webhooks.create")) lacks.push({ code: "author-lacks-permission" });

    for (const node of to === "on" ? channel.flow.nodes : []) {
      if (node.type !== "wake") continue;
      for (const { slot } of node.to as { slot: string }[]) slots.set(slot, new Set([...slots.get(slot) ?? [], ...(node.needs as string[] | undefined) ?? []]));
    }
    for (const [slot, needs] of slots) {
      const filling = channel.slots[slot], bots = filling && "bots" in filling ? filling.bots : [];
      if (!filling || ("bots" in filling && !bots.length)) { lacks.push({ code: "slot-empty", slot }); continue; }
      if (bots.length !== 1) { lacks.push({ code: "slot-group", slot }); continue; }
      const id = bots[0]!, found = bot(id), at = { slot, bot: id };
      if (!found?.ready) { lacks.push({ code: "bot-off", ...at }); continue; }
      if (found.owner !== null) lacks.push({ code: "bot-personal", ...at });
      if (!atLeast(level(author, id), "chat")) lacks.push({ code: "author-lacks-access", ...at });
      const called = slot === asks ? mcpToolOf(channel) : null;
      for (const [one, state] of [...[...needs].map((name) => [name, need(id, name)] as const), ...(called ? [[`mcp:${called.server}:${called.tool}`, tool(id, called.server, called.tool)] as const] : [])]) {
        if (state === "missing" || state === "asks") lacks.push({ code: `need-${state}`, ...at, need: one });
        else if (state === "by-trust" && !held?.has("bots.trust")) lacks.push({ code: "author-lacks-trust", ...at, need: one });
      }
    }
    return lacks;
  };
}
