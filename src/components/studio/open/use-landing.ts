import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { Asks } from "@/lib/studio/config/asks";
import type { OpenPlace } from "@/lib/studio/config/open-tree";
import { appResourceOf } from "@/lib/resource-grants";

const FIELDS = ["button", "input", "select", "textarea"].map((one) => `${one}:not(:disabled):not([tabindex="-1"])`).concat("a[href]").join();
/** What a person does that says they are no longer waiting to be taken there. */
const ACTS = ["pointerdown", "keydown", "wheel"] as const;

/** Not scrollIntoView, which would move the map under its own camera. */
function bringTo(row: HTMLElement, view: HTMLElement): void {
  const seen = view.getBoundingClientRect(), at = row.getBoundingClientRect(), scale = view.offsetHeight ? seen.height / view.offsetHeight : 1;
  view.scrollTop += (at.top - seen.top - Math.max(0, seen.height - at.height) / 2) / scale;
}

/** Keeps the row where it was brought to while the rest of the content comes. Returns how to stop, as anything the person does. */
function follow(row: HTMLElement, view: HTMLElement, content: Element): () => void {
  const watch = new ResizeObserver(() => { if (row.isConnected) bringTo(row, view); }), gone = new AbortController();
  const stop = () => { watch.disconnect(); gone.abort(); };
  watch.observe(content);
  for (const act of ACTS) window.addEventListener(act, stop, { capture: true, signal: gone.signal });
  return stop;
}

function rowIn(content: Element, name: string): HTMLElement | undefined {
  const app = appResourceOf(name);
  return [...content.querySelectorAll<HTMLElement>("[data-card-row], [data-studio-item]")].find(({ dataset }) => {
    if (dataset.cardRow !== undefined) return dataset.cardRow === name;
    const [, family, ...item] = dataset.studioItem!.split("/");
    return item.join("/") === name || (family === "app" && appResourceOf(item.join("/")) === app);
  });
}

/** Takes whoever followed a link to the row it names: in view, with the focus on what changes it, and its window open when
 * that is what was asked. A row that is not there may still come; until it does the focus is on the node, which is also where
 * a row this person is not shown leaves them, with nothing said of it. */
export function useLanding(asks: Asks, { bot, what }: OpenPlace, scroller: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>): void {
  const asked = useSyncExternalStore(asks.subscribe, asks.now);
  const following = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => following.current?.(), []);
  useLayoutEffect(() => {
    if (!asked || asked.bot !== bot || asked.target.open !== what) return;
    const { row: name, modal } = asked.target, within = content.current!, done = () => asks.done(asked);
    following.current?.();
    const arrive = (): boolean => {
      const row = name === undefined ? undefined : rowIn(within, name);
      if (!row) return false;
      bringTo(row, scroller.current!);
      following.current = follow(row, scroller.current!, within);
      const opens = modal === undefined ? null : row.querySelector<HTMLElement>("[data-card-window]"), field = opens ?? row.querySelector<HTMLElement>(FIELDS);
      if (!field) row.tabIndex = -1;
      (field ?? row).focus({ preventScroll: true });
      done();
      opens?.click();
      return true;
    };
    if (arrive()) return;
    within.closest<HTMLElement>("[role=treeitem]")?.focus({ preventScroll: true });
    if (name === undefined) { scroller.current!.scrollTop = 0; done(); return; }
    const watch = new MutationObserver(arrive);
    watch.observe(within, { childList: true, subtree: true });
    for (const act of ACTS) window.addEventListener(act, done, true);
    return () => {
      watch.disconnect();
      for (const act of ACTS) window.removeEventListener(act, done, true);
    };
  }, [asks, asked, bot, what, scroller, content]);
}
