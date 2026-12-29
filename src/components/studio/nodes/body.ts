import { useEffect, useRef, useState } from "react";
import { parseNodeId, type StudioItem, type StudioView } from "../../../../shared/studio";
import type { Bot } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { CODES } from "@/lib/studio/config/open-tree";
import type { Family } from "@/lib/studio/config/open-nodes";

export interface NodeBody {
  /** The id of the bot's node. */
  bot: string;
  view: StudioView;
  /** Keeps the reading still meanwhile. */
  hold: () => () => void;
  /** The last reading failed, and `view` is the one before. */
  stale?: boolean;
  /** The conversation with this bot is open beside the map. */
  chatOpen?: boolean;
  /** Reads the structure again. */
  reload: () => void;
}

export const itemsOf = (view: StudioView, bot: string, family: Family): StudioItem[] => view.items.filter((item) => item.holder === bot && CODES[family].includes(item.family));

/** Whether the bot has something this node shows whose items did not come yet, as right after it opens: `itemsOf` is empty
 * then, and that is not "none". */
export const waitingOf = (view: StudioView, bot: string, family: Family): boolean => {
  const has = view.nodes.find(({ id }) => id === bot)?.has;
  return has !== undefined && CODES[family].some((code) => has[code]?.length);
};

/** Whether the reading came without something this node shows: what is missing is not told as "none". */
export const missingOf = (view: StudioView, family: Family): boolean => view.unavailable.some((one) => CODES[family].includes(one));

export const useNodeBot = (node: string): Bot | undefined => {
  const id = parseNodeId(node)?.id;
  return useStoreSelector((state) => state.bots.find((bot) => bot.id === id));
};

/** How many of the bot's turns ended since this was drawn, and `onEnd` at each: a file written on the disk and an app
 * that lost its connection send no frame of the Studio. */
export function useTurnsEnded(busy: boolean, onEnd: () => void): number {
  const [ended, setEnded] = useState(0), before = useRef(busy), latest = useRef(onEnd);
  latest.current = onEnd;
  useEffect(() => {
    if (before.current && !busy) { setEnded((now) => now + 1); latest.current(); }
    before.current = busy;
  }, [busy]);
  return ended;
}
