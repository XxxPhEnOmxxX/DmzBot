// The history as a view of the Studio (2026-12-27-88, T16): it takes the place of the map and the list.
import { useEffect, useState } from "react";
import { askStudioNode, takeAskedChange, useAskedChange } from "@/lib/studio/asked";
import type { StudioTree } from "@/lib/studio/tree";
import { StudioHistory } from "./StudioHistory";

/** `selected`: the place in focus, whose changes the history opens with. */
export function useHistoryView(tree: StudioTree, selected: string | null) {
  const [on, setOn] = useState(false), [change, setChange] = useState<string>();
  const asked = useAskedChange();
  useEffect(() => {
    if (asked === null) return;
    takeAskedChange();
    setChange(asked);
    setOn(true);
  }, [asked]);
  const set = (now: boolean) => { setChange(undefined); setOn(now); };
  const node = selected === null ? undefined : tree.nodes.get(selected);
  const view = on ? <StudioHistory change={change} node={node && node.parent !== null ? { id: node.id, name: node.name } : undefined}
    // The page takes the one asked for to the middle once the map is back.
    onGo={(id) => { set(false); askStudioNode(id); }} /> : null;
  return { toggle: { on, set }, view };
}
