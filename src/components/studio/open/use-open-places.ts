import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { StudioView } from "../../../../shared/studio";
import type { Camera } from "@/lib/studio/camera";
import { OPEN_SCALE, openSize, type OpenWhat } from "@/lib/studio/config/open-nodes";
import { arrangeOpen, cornerOf, familyOf, openPlaces, viewToOpen, type OpenPlace } from "@/lib/studio/config/open-tree";
import { sizeAt, type Detail } from "@/lib/studio/detail";
import { layoutTree, type NodeSize, type StudioLayout } from "@/lib/studio/layout";
import { FAMILY, type StudioTree, type TreeNode } from "@/lib/studio/tree";
import { hasDraft, placeName, type StudioConfig } from "./studio-config";

const NONE: ReadonlyMap<string, OpenWhat> = new Map(), NO_DRAFTS: ReadonlyMap<string, readonly string[]> = new Map();
const never = () => () => {};
/** Coming back takes a little more than leaving did, so that a zoom held at the edge does not waver. */
const SLACK = 0.02;

/** What is open on the bots, placed in the tree: `whole` has a node for each. `arrange` puts it in a level of the tree and
 * lays that out. */
export function useOpenPlaces({ config, view, camera, built, screens }: { config: StudioConfig | undefined; view: StudioView; camera: Camera; built: StudioTree; screens?: ReadonlySet<string> }) {
  const open = useSyncExternalStore(config?.nodes.subscribe ?? never, () => config?.nodes.all() ?? NONE);
  const drafts = useSyncExternalStore(config?.drafts.subscribe ?? never, () => config?.drafts.all() ?? NO_DRAFTS);
  const close = useRef(false);
  const near = useSyncExternalStore(camera.subscribe, () => open.size > 0 && (close.current = camera.get().scale >= OPEN_SCALE + (close.current ? 0 : SLACK)));
  const viewport = useSyncExternalStore(camera.subscribe, () => (open.size ? camera.size() : null));
  const [measured, setMeasured] = useState(0), grown = useRef<string | null>(null);
  const { tree: whole, at } = useMemo(() => openPlaces(built, view, open), [built, view, open]);
  useEffect(() => { config?.nodes.keep((bot) => built.places.has(bot)); }, [config, built]);

  const latest = useRef(at);
  latest.current = at;
  const onMeasure = useCallback(({ bot, what }: OpenPlace, height: number) => {
    const name = placeName(bot, what), known = config!.seen.get(name);
    if (known?.height === height) return;
    config!.seen.set(name, { height, top: known?.top ?? 0 });
    grown.current = [...latest.current].find(([, one]) => one.bot === bot)?.[0] ?? null;
    setMeasured((now) => now + 1);
  }, [config]);

  const arrange = useCallback((shown: StudioTree, opened: ReadonlySet<string>, detail: Detail, near: boolean) => {
    const now = arrangeOpen(whole, shown, opened, at, near), plain = sizeAt(detail, screens);
    const sizeOf = !near || !at.size || !viewport ? plain : (node: TreeNode): NodeSize => {
      const place = at.get(node.key), usual = plain(node);
      return place ? { ...openSize(place.what, config!.seen.get(placeName(place.bot, place.what)) ?? null, viewport), gapBy: usual.height } : usual;
    };
    return { ...now, layout: layoutTree(now.tree, now.opened, sizeOf) };
    // `measured` stands for what is in `seen`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whole, at, screens, viewport, config, measured]);

  /** Whether a node says that text was typed and not saved: the family's own, or the bot for what is not drawn. */
  const draftOn = (node: TreeNode, tree: StudioTree, opened: ReadonlySet<string>): boolean => {
    if (!drafts.size) return false;
    if (node.kind === FAMILY) {
      const what = familyOf(node.name), bot = node.parent === null ? undefined : whole.nodes.get(node.parent);
      return what !== undefined && hasDraft(drafts.get(bot?.id ?? ""), what);
    }
    const fields = node.kind === "bot" ? drafts.get(node.id) : undefined;
    if (!fields) return false;
    const drawn = new Set<string | undefined>(opened.has(node.key) ? node.children.map((child) => familyOf(tree.nodes.get(child)!.name)) : []);
    return fields.some((field) => !drawn.has(field.split("/")[0]));
  };
  return { whole, at, near, arrange, onMeasure, draftOn, grown };
}

/** Takes the camera to what was just opened, and keeps the corner of what opens, grows or closes where it was. */
export function useOpening({ camera, whole, at, grown }: { camera: Camera; whole: StudioTree; at: ReadonlyMap<string, OpenPlace>; grown: { current: string | null } }) {
  const known = useRef(at), arriving = useRef<string | null>(null), there = useRef(false);
  const latest = useRef(whole);
  useLayoutEffect(() => { latest.current = whole; });
  // Once it came to life size, going farther out again is someone's own doing, by whatever way.
  useEffect(() => camera.subscribe(() => {
    if (arriving.current === null) return;
    if (camera.get().scale >= 1) there.current = true;
    else if (there.current) arriving.current = null;
  }), [camera]);

  return useMemo(() => {
    /** The place, or the nearest over it that is drawn. */
    const shownIn = (layouts: readonly StudioLayout[], key: string | null): string | null => {
      while (key !== null && layouts.some(({ boxes }) => !boxes.has(key!))) key = key.includes("/") ? key.slice(0, key.lastIndexOf("/")) : null;
      return key;
    };
    const aim = (layout: StudioLayout) => {
      const key = arriving.current === null ? null : shownIn([layout], arriving.current), size = camera.size();
      if (key === null || !size) return;
      if (camera.get().scale >= 1) there.current = true;
      const view = camera.get(), next = viewToOpen(view, layout.boxes.get(key)!, latest.current.nodes.get(key)?.side, size);
      if (next !== view) camera.set(next, { animate: true });
    };
    return {
      /** What just opened, once. */
      opened: (now: ReadonlyMap<string, OpenPlace>): { came: string | null; changed: string | null } => {
        const before = known.current;
        known.current = now;
        if (before === now) return { came: null, changed: null };
        const came = [...now].findLast(([key, { bot, what }]) => before.get(key)?.what !== what || before.get(key)?.bot !== bot)?.[0] ?? null;
        if (came !== null) { arriving.current = came; there.current = false; }
        return { came, changed: came ?? [...before.keys()].find((key) => !now.has(key)) ?? null };
      },
      /** How far the map goes for this place to stay where it was. */
      drift: (key: string, before: StudioLayout, after: StudioLayout): { x: number; y: number } | null => {
        const held = shownIn([before, after], key);
        if (held === null) return null;
        const side = held.includes("/") ? latest.current.nodes.get(held)?.side : undefined, from = cornerOf(before.boxes.get(held)!, side), to = cornerOf(after.boxes.get(held)!, side);
        return { x: from.x - to.x, y: from.y - to.y };
      },
      grew: () => { const key = grown.current; grown.current = null; return key; },
      aim,
      approach: (key: string, layout: StudioLayout) => { arriving.current = key; there.current = false; aim(layout); },
      /** The person took the map, or something else did. */
      stop: () => { arriving.current = null; },
    };
  }, [camera, grown]);
}
