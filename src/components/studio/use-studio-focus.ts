import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioTree } from "@/lib/studio/tree";

/** Long enough for a pointer on its way elsewhere to light nothing, short enough not to be waited for. */
const SETTLES_MS = 120;

/** Which place is looked at: the one pointed at, or else the one selected. `preview` and `selection` close each, and are
 * there only while there is something to close (useEscapeLayers). */
export function useStudioFocus(tree: StudioTree) {
  const [pointedAt, setPointed] = useState<string | null>(null), [chosen, setSelected] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const point = useCallback((key: string | null) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPointed(key), SETTLES_MS);
  }, []);
  const closePreview = useCallback(() => { clearTimeout(timer.current); setPointed(null); }, []);
  const select = useCallback((key: string | null) => { clearTimeout(timer.current); setPointed(null); setSelected(key); }, []);
  const unselect = useCallback(() => select(null), [select]);
  // A place that left the reading holds nothing.
  const there = (key: string | null) => (key !== null && tree.nodes.has(key) ? key : null);
  const pointed = there(pointedAt), selected = there(chosen);
  return {
    focus: pointed ?? selected, selected, point, select,
    preview: pointed !== null && pointed !== selected ? closePreview : undefined,
    selection: selected !== null ? unselect : undefined,
  };
}
