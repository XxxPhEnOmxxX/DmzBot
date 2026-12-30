// Who hears that a bot asked for something (2026-12-27-89), and how: one line in their own inbox (person-inbox.ts), once
// for each item while the request is open. Security invariant: it names the bot and the item, never the reason nor the
// conversation, and it is told only to who may connect the item.
import type { ConnectionAsk } from "../../shared/connection-ask.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { BotRecord } from "../store.ts";
import { itemName } from "./connection-asks.ts";
import type { PersonInbox } from "./person-inbox.ts";

export interface ConnectionNoticeDeps {
  bot(id: string): BotRecord | null | undefined;
  inbox(): Pick<PersonInbox, "tellOnce" | "over">;
  ownerOf(bot: BotRecord): string | null;
  /** The active ones who answer for the bot through its group, the nearest first. */
  responsiblesOf(bot: BotRecord): readonly string[];
  /** Everyone who holds what connecting the item takes. */
  holdersOf(item: string): readonly string[];
  /** Whether this person may connect the item now. */
  may(person: string, bot: BotRecord, item: string): boolean;
  language(person: string): string | undefined;
}

const about = (bot: string, item: string) => `connection:${bot}:${item}`;

export function createConnectionNotice(deps: ConnectionNoticeDeps) {
  return {
    /** To the first of them who may connect it and has an inbox; with nobody left, the request waits in the bot's settings. */
    tell(botId: string, item: string): void {
      const bot = deps.bot(botId);
      if (!bot) return;
      const owner = deps.ownerOf(bot), order = new Set([...(owner ? [owner] : []), ...deps.responsiblesOf(bot), ...deps.holdersOf(item)]);
      for (const person of order) {
        if (!deps.may(person, bot, item)) continue;
        const say = (key: ServerLineKey, params?: Record<string, string | number>) => serverLine(deps.language(person), key, params);
        const connectionAsk: ConnectionAsk = { botId, item };
        if (deps.inbox().tellOnce(person, about(botId, item), {
          kind: "notice", from: { name: bot.name, botId }, notify: "incident", title: say("server.connection.notice.title", { who: bot.name }),
          text: say("server.connection.notice.text", { who: bot.name, what: itemName(item, say) }), connectionAsk,
        })) return;
      }
    },
    over(botId: string, items: readonly string[]): void {
      for (const item of items) deps.inbox().over(about(botId, item));
    },
  };
}

export interface Audience {
  everyone: boolean;
  /** The group whose people talk to it; null when none does through a group. */
  group: string | null;
  inGroup: readonly string[];
  /** Everyone who does, those of the group and its owner too. */
  people: readonly string[];
  nameOf(person: string): string;
}

/** Who talks to the bot, in one sentence. */
export function audienceLine({ everyone, group, inGroup, people, nameOf }: Audience, say: (key: ServerLineKey, params?: Record<string, string | number>) => string): string {
  if (everyone) return say("server.connection.audience.everyone");
  const covered = new Set(group === null ? [] : inGroup), others = [...new Set(people)].filter((one) => !covered.has(one)), count = others.length;
  if (group !== null && covered.size) {
    return count === 0 ? say("server.connection.audience.group", { group }) : count === 1 ? say("server.connection.audience.groupOne", { group }) : say("server.connection.audience.groupMore", { group, count });
  }
  return count === 0 ? say("server.connection.audience.nobody") : count === 1 ? say("server.connection.audience.only", { name: nameOf(others[0]!) }) : say("server.connection.audience.people", { count });
}
