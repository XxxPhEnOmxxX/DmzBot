import { useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { t } from "@/lib/i18n";
import { brought, centred, type Camera } from "@/lib/studio/camera";
import type { Detail, Showing } from "@/lib/studio/detail";
import { nextKey, shownKey } from "@/lib/studio/keys";
import type { StudioLayout } from "@/lib/studio/layout";
import type { OpenedChoice } from "@/lib/studio/opened";
import { branchTo } from "@/lib/studio/search";
import { detailFor, scaleFor, wholeView, type Arrange } from "@/lib/studio/travel";
import { isStructure, type StudioTree, type TreeNode } from "@/lib/studio/tree";

/** A place to show and give the focus to, or everything. */
export type StudioTarget = { key: string } | { all: true };

const ZOOM_STEP = 1.25;
const ITEM = "[role=treeitem]", OPEN = "[data-studio-open]";
const CONTROLS = ["button", "input", "select", "textarea"].map((one) => `${one}:not(:disabled):not([tabindex="-1"])`).concat("a[href]", "[tabindex='0']").join();

/** Takes the focus into a node that is open in place. */
function goInto(item: Element): boolean {
  const open = item.querySelector(OPEN);
  (open?.querySelector<HTMLElement>(`[data-studio-open-content] :is(${CONTROLS})`) ?? open?.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
  return open !== null;
}

interface TreeKeys {
  camera: Camera;
  /** Everything there is, and what this level draws of it. */
  whole: StudioTree;
  tree: StudioTree;
  opened: ReadonlySet<string>;
  layout: StudioLayout;
  showing: Showing;
  person?: string;
  choice: OpenedChoice;
  goTo?: StudioTarget;
  arrange?: Arrange;
  onChoice: (choice: OpenedChoice) => void;
  onToggle: (node: TreeNode) => void;
  /** `adds`: to what is selected already, or takes it away from there. */
  onSelect: (node: TreeNode, adds?: boolean) => void;
  onOpen: (node: TreeNode) => void;
  /** F2 on a bot: its card. */
  onConfigure?: (node: TreeNode) => void;
  onRetry: () => void;
}

/**
 * The tree under the keyboard: one stop of Tab, which is always drawn, and the keys that go from it. `props` go on the
 * element around the canvas; `land` is asked at each new layout, before anything else holds the map still.
 */
export function useTreeKeys({ camera, whole, tree, opened, layout, showing, person, choice, goTo, arrange, onChoice, onToggle, onSelect, onOpen, onConfigure, onRetry }: TreeKeys) {
  const [current, setCurrent] = useState(tree.root);
  const [focused, setFocused] = useState(false);
  // A node that was put elsewhere takes the keyboard with it.
  const place = whole.nodes.has(current) ? current : whole.places.get(current.slice(current.lastIndexOf("/") + 1))?.[0] ?? current;
  const stop = shownKey(tree, opened, place);
  const element = useRef<HTMLDivElement>(null);
  /** The focus is in the tree, also after the node that had it is gone. */
  const inside = useRef(false);
  const asked = useRef(false), moving = useRef(false);
  const landing = useRef<{ key: string } | { level: Detail; from: Detail } | null>(null);
  /** The place just arrived at, until it is the stop. */
  const arriving = useRef<string | null>(null);

  const reveal = (key: string) => {
    const box = layout.boxes.get(key), size = camera.size();
    if (!box || !size) return;
    const view = camera.get(), next = brought(view, box, size);
    if (next !== view) camera.set(next);
  };
  const seeAll = () => {
    const size = camera.size();
    if (!size) { camera.fit(layout.bounds); return; }
    const { view, detail } = wholeView(whole, showing, choice, person, size, arrange);
    landing.current = detail === showing.detail ? null : { level: detail, from: showing.detail };
    camera.set(view);
  };
  const land = (): boolean => {
    const to = landing.current, size = camera.size();
    if (!to || !size) return false;
    if ("level" in to) {
      // The level it was asked at is still drawn, as where the map opens.
      if (to.level !== showing.detail && to.from === showing.detail) return false;
      landing.current = null;
      if (to.level !== showing.detail) return false;
      camera.set(wholeView(whole, showing, choice, person, size, arrange).view);
      return true;
    }
    const box = layout.boxes.get(to.key);
    if (!box) return false;
    landing.current = null;
    camera.set(centred(box, size, camera.get().scale));
    asked.current = true;
    arriving.current = to.key;
    setCurrent(to.key);
    return true;
  };

  useLayoutEffect(() => {
    if (!goTo) return;
    if ("all" in goTo) { seeAll(); return; }
    const { key } = goTo;
    if (!whole.nodes.has(key)) return;
    landing.current = { key };
    const closed = branchTo(whole, key).filter((one) => !opened.has(one)), level = detailFor(whole, key, showing), size = camera.size();
    if (closed.length) onChoice(new Map([...choice, ...closed.map((one) => [one, true] as const)]));
    if (level !== showing.detail && size) camera.zoomAt({ x: size.width / 2, y: size.height / 2 }, scaleFor(level) / camera.get().scale);
    land();
    // Only a new target takes the map anywhere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goTo]);

  useLayoutEffect(() => {
    const lost = inside.current && (document.activeElement === null || document.activeElement === document.body);
    if (!asked.current && !lost) return;
    // Arrived in this very commit: the stop is still the one before, and focusing it would take the arrival back.
    const waits = arriving.current;
    arriving.current = null;
    if (waits !== null && waits !== stop) return;
    const item = [...element.current!.querySelectorAll<HTMLElement>(ITEM)].find(({ dataset }) => dataset.key === stop);
    if (!item) return;
    asked.current = false;
    if (lost) reveal(stop);
    // What followed a link may have put the focus on a row inside the node while it was being drawn: it stays there.
    if (item.querySelector(OPEN)?.contains(document.activeElement)) return;
    moving.current = true;
    item.focus({ preventScroll: true });
    moving.current = false;
  });

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // A window opened from a node is in it for React, and an open node has its own keys.
    if (!event.currentTarget.contains(event.target as Element) || (event.target as Element).closest(OPEN)) return;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || (event.target as Element).closest("input, textarea, select, [contenteditable]")) return;
    const node = tree.nodes.get(stop)!, branch = node.children.length > 0;
    const zoom = (factor: number) => {
      const size = camera.size(), box = layout.boxes.get(stop), { x, y, scale } = camera.get();
      if (!size) return;
      const at = box && { x: x + (box.x + box.width / 2) * scale, y: y + (box.y + box.height / 2) * scale };
      const seen = at && at.x >= 0 && at.y >= 0 && at.x <= size.width && at.y <= size.height;
      camera.zoomAt(seen ? at : { x: size.width / 2, y: size.height / 2 }, factor, { animate: true });
    };
    const act = (): boolean => {
      switch (event.key) {
        case "+": zoom(ZOOM_STEP); return true;
        case "-": zoom(1 / ZOOM_STEP); return true;
        case "0": seeAll(); return true;
        case " ": if (!event.repeat && isStructure(node.kind)) onSelect(node, true); return true;
        case "F2":
          if (node.kind !== "bot" || !onConfigure) return false;
          if (!event.repeat) onConfigure(node);
          return true;
        case "Enter":
          if (event.repeat) return true;
          if (!event.shiftKey && goInto(event.target as Element)) return true;
          if (event.shiftKey) { if (branch && node.key !== tree.root) onToggle(node); }
          else if (node.missing) onRetry();
          else if (node.kind === "bot" || node.kind === "person") onOpen(node);
          else if (branch && node.key !== tree.root) onToggle(node);
          else if (isStructure(node.kind)) onSelect(node);
          return true;
        case "ArrowUp": case "ArrowDown": case "ArrowLeft": case "ArrowRight": case "Home": case "End": {
          const next = nextKey(tree, opened, stop, event.key);
          const outward = event.key === "ArrowLeft" ? "left" : event.key === "ArrowRight" ? "right" : null;
          if (next !== null) { reveal(next); asked.current = true; setCurrent(next); }
          else if (branch && !opened.has(stop) && outward && (!node.side || node.side === outward)) onToggle(node);
          return true;
        }
        default: return false;
      }
    };
    landing.current = null;
    if (act()) event.preventDefault();
  };

  const onFocus = (event: FocusEvent<HTMLElement>) => {
    const target = event.target as HTMLElement, item = target.closest<HTMLElement>(ITEM), key = item?.dataset.key;
    if (!item || key === undefined) return;
    inside.current = true;
    setFocused(true);
    setCurrent(key);
    if (target.closest(OPEN)) return;
    // A click lands on a button of the node: the keys go on from the node itself.
    if (target !== item) { item.focus({ preventScroll: true }); return; }
    if (!moving.current && item.matches(":focus-visible")) reveal(key);
  };
  const onBlur = (event: FocusEvent<HTMLElement>) => {
    // A node that is gone takes the focus with it; that is not leaving the tree.
    if (!event.target.isConnected || event.currentTarget.contains(event.relatedTarget)) return;
    inside.current = false;
    setFocused(false);
  };

  /** The focus to a place, once it is drawn. */
  const take = (key: string) => { asked.current = true; setCurrent(key); };

  return {
    stop, land, take,
    /** Somewhere else was asked for since. */
    giveUp: () => { landing.current = null; },
    /** The place in focus, or null while the focus is elsewhere. */
    focused: focused ? stop : null,
    props: { ref: element, role: "tree", "aria-multiselectable": true, "aria-label": t("studio.tree"), onKeyDown, onFocus, onBlur, onPointerDownCapture: () => { landing.current = null; } },
  };
}
