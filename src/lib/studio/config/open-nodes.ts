// What is open on the map to configure each bot (2026-12-27-87): one thing at a time on a bot, its card or one of its
// families, and as many bots at once as the person wants. Lives outside React, for as long as the page does.
import type { Size } from "../layout";

export const FAMILIES = ["tools", "folders", "memory", "skills", "routines", "links"] as const;
export type Family = (typeof FAMILIES)[number];
export type OpenWhat = "card" | Family;

export interface OpenNodes {
  /** In place of whatever was open on that bot. */
  open(bot: string, what: OpenWhat): void;
  close(bot: string): void;
  of(bot: string): OpenWhat | null;
  /** Closes what is open on every bot that is no longer there. */
  keep(there: (bot: string) => boolean): void;
  /** Called on every change. Returns how to stop. */
  subscribe(listener: () => void): () => void;
}

export function createOpenNodes(): OpenNodes {
  const opened = new Map<string, OpenWhat>(), listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };
  return {
    open: (bot, what) => {
      if (opened.get(bot) === what) return;
      opened.set(bot, what);
      notify();
    },
    close: (bot) => { if (opened.delete(bot)) notify(); },
    of: (bot) => opened.get(bot) ?? null,
    keep: (there) => {
      const gone = [...opened.keys()].filter((bot) => !there(bot));
      for (const bot of gone) opened.delete(bot);
      if (gone.length) notify();
    },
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

/** The room the tree keeps for an open node, in the map's own units: what it takes of the screen at the smallest zoom it is
 * drawn at, so that no zoom arranges the tree again. `measured` and `viewport` are in pixels of the screen. */
export function openSize(what: OpenWhat, measured: Pick<Size, "height"> | null, viewport: Size): Size {
  const width = Math.min(what === "card" ? CARD_WIDTH : WIDTH, viewport.width);
  const height = Math.min(measured?.height ?? UNMEASURED, viewport.height * TALLEST);
  return { width: Math.ceil(width / OPEN_SCALE), height: Math.ceil(height / OPEN_SCALE) };
}
