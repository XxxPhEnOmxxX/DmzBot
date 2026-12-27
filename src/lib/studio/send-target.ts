// Who a message written over the map goes to (2026-12-27-86): whoever it tags, else the bots selected, else the
// person's own bot.
import { parseNodeId } from "../../../shared/studio";
import { canChat } from "@/lib/can-chat";
import { myDefaultBot } from "@/lib/default-bot";
import { mapDelivery, mapMessageTargets, type MapComposerBot, type MapComposerTeam } from "@/lib/map-composer";
import type { Bot } from "@/state/store";

export type TargetBot = MapComposerBot & Pick<Bot, "yourAccess" | "settingsOnly">;

export interface SendTarget {
  /** Nobody when there is no one to send to: the message cannot go. */
  botIds: string[];
  why: "tagged" | "selected" | "main";
  /** The names of what is selected, for the person's own bot to know what the message is about. */
  about: string[];
  /** The one that passes an `@everyone` on. */
  lead?: MapComposerBot;
  /** What to send in place of what was written: a stop without its tags. */
  text?: string;
  /** The message without its tags, for the server to say whether it is a stop. */
  words: string;
  /** Tags that are nobody's the person talks to. */
  unknown: string[];
}

/** Bots the person does not talk to take no part, by tag, by selection or in `@everyone`. `stop` is for a message the
 * server took for a stop. */
export function sendTarget(text: string, selection: readonly { id: string; name: string }[], bots: readonly TargetBot[], viewer: string | null | undefined,
  { teams = [], stop = false }: { teams?: readonly MapComposerTeam[]; stop?: boolean } = {}): SendTarget {
  const offered = bots.filter((bot) => !bot.hidden && canChat(bot));
  const targets = mapMessageTargets(text, offered, teams), { words, unknown } = targets;
  if (targets.botIds.length) return { ...mapDelivery(targets, offered, stop, viewer), why: "tagged", about: [], words, unknown };

  const ids = new Set(offered.map(({ id }) => id));
  const selected = new Set(selection.map(({ id }) => parseNodeId(id)).flatMap((node) => (node?.kind === "bot" && ids.has(node.id) ? [node.id] : [])));
  if (selected.size) return { botIds: [...selected], why: "selected", about: [], words, unknown };

  const main = myDefaultBot(offered, viewer);
  return { botIds: main ? [main.id] : [], why: "main", about: [...new Map(selection.map(({ id, name }) => [id, name])).values()], words, unknown };
}
