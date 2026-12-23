// What an entry channel lacks to be turned on, as codes: the screen and the bot's tool put them in words.
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import { atLeast } from "../../shared/bot-access.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { refuse } from "../event-channels/channels.ts";
import type { EventChannels } from "../event-channels/store.ts";

export type ReadinessCode =
  | "polls" | "no-secret" | "author-inactive" | "author-lacks-permission"
  /** A slot with several bots or a team waits for groups (F5b). */
  | "slot-empty" | "slot-group" | "bot-off" | "bot-personal" | "author-lacks-access"
  | "need-missing" | "need-asks" | "author-lacks-trust";
export interface Lack { code: ReadinessCode; slot?: string; bot?: string; need?: string }
/** `by-trust`: allowed without asking only because the bot is trusted with it, which its author has to be able to give. */
export type NeedState = "allowed" | "by-trust" | "asks" | "missing";
/** `owner`: the person it belongs to, or null for the organization's. */
export interface ChannelBot { ready: boolean; owner: string | null }

export interface ReadinessDeps {
  channels: Pick<EventChannels, "get" | "secret">;
  people: { permissionsOf(person: string): ReadonlySet<Permission> | null };
  level(person: string, botId: string): BotAccessLevel;
  bot(id: string): ChannelBot | null;
  need(botId: string, need: string): NeedState;
}

export function createChannelReadiness({ channels, people, level, bot, need }: ReadinessDeps) {
  /** `author`: who would answer for it from now on. Empty: it may be turned on. */
  return (channelId: string, author: string): Lack[] => {
    const channel = channels.get(channelId) ?? refuse(404, "There is no such channel."), held = people.permissionsOf(author);
    const lacks: Lack[] = [];
    if (channel.flow.nodes.some((node) => node.type === "source" && node.mode !== "webhook")) lacks.push({ code: "polls" });
    if (channels.secret(channelId, "secret") === null) lacks.push({ code: "no-secret" });
    if (!held) lacks.push({ code: "author-inactive" });
    else if (!held.has("webhooks.create")) lacks.push({ code: "author-lacks-permission" });

    const slots = new Map<string, Set<string>>();
    for (const node of channel.flow.nodes) {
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
      for (const one of needs) {
        const state = need(id, one);
        if (state === "missing" || state === "asks") lacks.push({ code: `need-${state}`, ...at, need: one });
        else if (state === "by-trust" && !held?.has("bots.trust")) lacks.push({ code: "author-lacks-trust", ...at, need: one });
      }
    }
    return lacks;
  };
}
