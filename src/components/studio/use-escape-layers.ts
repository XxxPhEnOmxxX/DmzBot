import { useEffect, useRef } from "react";

type Close = (() => void) | undefined;

/** Escape closes one thing at a time: the message bar, then the preview, then the selection. Each is given while it is
 * open. An Escape that something else has already used, or that is for a window or a menu over the map, is left alone. */
export function useEscapeLayers(layers: { bar?: Close; preview?: Close; selection?: Close }): void {
  const latest = useRef(layers);
  latest.current = layers;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || (event.target as Element).closest?.("[role=dialog], [role=menu], [role=listbox]")) return;
      const { bar, preview, selection } = latest.current, close = bar ?? preview ?? selection;
      if (!close) return;
      event.preventDefault();
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
