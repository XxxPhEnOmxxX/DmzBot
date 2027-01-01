// What is open on the map to configure each bot (2026-12-27-87): one thing at a time on a bot, its card or one of its
// families, and as many bots at once as the person wants. Lives outside React, for as long as the page does.
import type { Box, View } from "../camera";
import type { Size } from "../layout";
import type { Side } from "../tree";

export const FAMILIES = ["tools", "folders", "memory", "skills", "routines", "links", "channels"] as const;
export type Family = (typeof FAMILIES)[number];
/** `channel`: a channel's own node, opened where it is. */
/** `unit`: the node of a group or of the company, which keeps what hangs from it. `person`: a person's node, the same way. */
export type OpenWhat = "card" | "channel" | "unit" | "person" | Family;

export interface OpenNodes {
  /** In place of whatever was open on that bot. */
  open(bot: string, what: OpenWhat): void;
  close(bot: string): void;
  of(bot: string): OpenWhat | null;
  /** All of it, the last one opened last: the same map until something changes. */
  all(): ReadonlyMap<string, OpenWhat>;
  /** Closes what is open on every bot that is no longer there. */
  keep(there: (bot: string) => boolean): void;
  /** Called on every change. Returns how to stop. */
  subscribe(listener: () => void): () => void;
}

export function createOpenNodes(): OpenNodes {
  let opened: ReadonlyMap<string, OpenWhat> = new Map();
  const listeners = new Set<() => void>();
  const change = (next: ReadonlyMap<string, OpenWhat>) => {
    opened = next;
    for (const listener of listeners) listener();
  };
  const without = (gone: (bot: string) => boolean) => {
    const next = new Map([...opened].filter(([bot]) => !gone(bot)));
    if (next.size !== opened.size) change(next);
  };
  return {
    open: (bot, what) => {
      if (opened.get(bot) === what) return;
      change(new Map([...opened].filter(([one]) => one !== bot)).set(bot, what));
    },
    close: (bot) => without((one) => one === bot),
    of: (bot) => opened.get(bot) ?? null,
    all: () => opened,
    keep: (there) => without((bot) => !there(bot)),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** The smallest zoom an open node is drawn at; farther out it is a summary. */
export const OPEN_SCALE = 0.78;
const WIDTH = 360, CARD_WIDTH = 440;
/** How much of the map's height an open node may take; the rest scrolls inside it. */
const TALLEST = 0.7;
/** Until its content is measured. */
const UNMEASURED = 240;

/** The width of an open node and the height it scrolls past, in pixels of the screen. */
export const openLimits = (what: OpenWhat, viewport: Size): Size => ({ width: Math.min(what === "card" ? CARD_WIDTH : WIDTH, viewport.width), height: Math.floor(viewport.height * TALLEST) });

/** What the pill at the foot of the map takes of it, and the least an open node is cut to for it. */
const PILL = 66, SHORTEST = 160;

/** How tall an open node may be on the screen with its top at `top`: its limit, and never down under the pill. */
export const openRoom = (limit: number, top: number, viewport: Size): number => Math.min(limit, Math.max(SHORTEST, Math.floor(viewport.height - PILL - top)));

/** Where an open node falls on the screen. `box` is the room the tree keeps for it. */
export function openOnScreen(what: OpenWhat, view: View, box: Box, side: Side | undefined, viewport: Size): Box {
  const grows = Math.max(1, view.scale), { width: wide, height: limit } = openLimits(what, viewport), width = wide * grows;
  const x = view.x + (side === "left" ? (box.x + box.width) * view.scale - width : box.x * view.scale), y = view.y + box.y * view.scale;
  return { x, y, width, height: openRoom(Math.min(limit, box.height * OPEN_SCALE) * grows, y, viewport) };
}

/** The room the tree keeps for an open node, in the map's own units: what it takes of the screen at the smallest zoom it is
 * drawn at, so that no zoom arranges the tree again. `measured` and `viewport` are in pixels of the screen. */
export function openSize(what: OpenWhat, measured: Pick<Size, "height"> | null, viewport: Size): Size {
  const { width, height: limit } = openLimits(what, viewport), height = Math.min(measured?.height ?? UNMEASURED, limit);
  return { width: Math.ceil(width / OPEN_SCALE), height: Math.ceil(height / OPEN_SCALE) };
}
