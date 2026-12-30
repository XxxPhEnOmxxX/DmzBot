import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from "react";
import type { Side } from "@/lib/studio/tree";
import { createAsks, type Asks } from "@/lib/studio/config/asks";
import { createDrafts, type Drafts } from "@/lib/studio/config/drafts";
import { createOpenNodes, type OpenNodes, type OpenWhat } from "@/lib/studio/config/open-nodes";
import type { ConfigTarget } from "@/lib/studio/config/targets";

/** What the map holds of the configuration for as long as the page lives: what is open, what was typed and not saved, and
 * the one reading card. */
export interface StudioConfig {
  nodes: OpenNodes;
  drafts: Drafts;
  reading: Reading;
  asks: Asks;
  /** How tall each open node was and how far down it was read, for when it is drawn again: by placeName. */
  seen: Map<string, { height: number; top: number }>;
}

interface Reading {
  /** Closes the card there was. Returns what to call when this one is gone. */
  take(close: () => void): () => void;
  close(): (() => void) | undefined;
  subscribe(listener: () => void): () => void;
}

function createReading(): Reading {
  let current: (() => void) | undefined;
  const listeners = new Set<() => void>();
  const put = (next: typeof current) => { current = next; for (const listener of listeners) listener(); };
  return {
    take: (close) => {
      const before = current;
      put(close);
      before?.();
      return () => { if (current === close) put(undefined); };
    },
    close: () => current,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

export const createStudioConfig = (): StudioConfig => ({ nodes: createOpenNodes(), drafts: createDrafts(), reading: createReading(), asks: createAsks(), seen: new Map() });
/** Opens the bot (its node id) at a place of its configuration, and takes the person there. */
export function goToConfig({ nodes, asks }: StudioConfig, bot: string, target: ConfigTarget): void {
  nodes.open(bot, target.open);
  asks.ask(bot, target);
}
export const placeName = (bot: string, what: OpenWhat): string => `${what}:${bot}`;

/** The name a draft is kept by: what holds the field comes first, so that its node says there is one. */
export const draftField = (what: OpenWhat, name: string): string => `${what}/${name}`;
export const hasDraft = (fields: readonly string[] | undefined, what: OpenWhat): boolean => fields?.some((field) => field.startsWith(`${what}/`)) ?? false;

/** What Escape closes of the configuration, for useEscapeLayers: the reading card, and the open node with the focus in it,
 * or else the last one opened. */
export function useConfigLayers({ nodes, reading }: StudioConfig): { card?: () => void; node?: () => void } {
  const card = useSyncExternalStore(reading.subscribe, reading.close), all = useSyncExternalStore(nodes.subscribe, nodes.all);
  const close = useCallback(() => {
    const own = document.activeElement?.closest("[role=treeitem]")?.querySelector<HTMLElement>("[data-studio-open]")?.dataset.studioOpen, last = [...nodes.all().keys()].at(-1);
    if (own !== undefined || last !== undefined) nodes.close(own ?? last!);
  }, [nodes]);
  return { card, node: all.size ? close : undefined };
}

/** The browser asks before the page is left with text that was not saved. */
export function useUnsavedGuard(drafts: Drafts): void {
  const any = useSyncExternalStore(drafts.subscribe, drafts.any);
  useEffect(() => {
    if (!any) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [any]);
}

/** What an open node gives to what is drawn in it. */
export interface OpenNodeHold {
  /** Where the reading card goes: beside the node, on the side away from the company. */
  slot: HTMLElement | null;
  side: Side | undefined;
  config: StudioConfig;
  /** Moves the map by no more than it takes for this to be in view. */
  bring: (element: HTMLElement) => void;
}
export const OpenNodeContext = createContext<OpenNodeHold | null>(null);
export function useOpenNode(): OpenNodeHold {
  const hold = useContext(OpenNodeContext);
  if (!hold) throw new Error("only inside an OpenNode");
  return hold;
}
