// Who a message written over the map goes to (2026-12-27-86): whoever it tags, else the bots selected, else the
// person's own bot.
import { parseNodeId } from "../../../shared/studio";
import { canChat } from "@/lib/can-chat";
import { FAMILY, ITEM, type StudioTree } from "@/lib/studio/tree";
import { myDefaultBot } from "@/lib/default-bot";
import { mapDelivery, mapMessageTargets, type MapComposerBot, type MapComposerTeam } from "@/lib/map-composer";
import type { Bot } from "@/state/store";

/** A place selected on the map. `ids`: what it stands for, when that is not the place itself. */
export interface Place { id: string; name: string; ids?: readonly string[] }
/** As many ids of the map as a message may carry (server/studio-focus.ts). */
const FOCUS_LIMIT = 40;

/** The place of a key. A family is no thing of its own: it stands for who has it and for what is in it. */
export function placeOf({ nodes }: Pick<StudioTree, "nodes">, key: string): Place | null {
  const node = nodes.get(key);
  if (!node) return null;
  const { id, kind, name } = node;
  if (kind !== FAMILY) return { id, name };
  // `family:<holder>:<family>`, and a holder has a colon of its own.
  const holder = id.slice(FAMILY.length + 1, id.lastIndexOf(":"));
  return { id, name, ids: [holder, ...node.children.flatMap((child) => { const item = nodes.get(child); return item?.kind === ITEM ? [item.id] : []; })] };
}

export const focusOf = (places: readonly Place[]): string[] => [...new Set(places.flatMap(({ id, ids }) => ids ?? [id]))].slice(0, FOCUS_LIMIT);

export type TargetBot = MapComposerBot & Pick<Bot, "yourAccess" | "settingsOnly">;

export interface SendTarget {
  /** Nobody when there is no one to send to: the message cannot go. */
  botIds: string[];
  why: "tagged" | "selected" | "main";
  /** What is selected, for the person's own bot to know what the message is about. */
  about: Place[];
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
export function sendTarget(text: string, selection: readonly Place[], bots: readonly TargetBot[], viewer: string | null | undefined,
  { teams = [], stop = false }: { teams?: readonly MapComposerTeam[]; stop?: boolean } = {}): SendTarget {
  const offered = bots.filter((bot) => !bot.hidden && canChat(bot));
  const targets = mapMessageTargets(text, offered, teams), { words, unknown } = targets;
  if (targets.botIds.length) return { ...mapDelivery(targets, offered, stop, viewer), why: "tagged", about: [], words, unknown };

  const ids = new Set(offered.map(({ id }) => id));
  const selected = new Set(selection.map(({ id }) => parseNodeId(id)).flatMap((node) => (node?.kind === "bot" && ids.has(node.id) ? [node.id] : [])));
  if (selected.size) return { botIds: [...selected], why: "selected", about: [], words, unknown };

  const main = myDefaultBot(offered, viewer);
  return { botIds: main ? [main.id] : [], why: "main", about: [...new Map(selection.map((place) => [place.id, place])).values()], words, unknown };
}
