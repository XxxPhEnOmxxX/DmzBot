import { useEffect, useRef } from "react";

type Close = (() => void) | undefined;

/** Escape closes one thing at a time: the reading card, the message bar, the open node, the preview and the selection, in
 * this order. Each is given while it is open. An Escape that something else has already used, or that is for a window or a
 * menu over the map or for the conversation beside it, is left alone. */
export function useEscapeLayers(layers: { card?: Close; bar?: Close; node?: Close; preview?: Close; selection?: Close }): void {
  const latest = useRef(layers);
  latest.current = layers;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || (event.target as Element).closest?.("[role=dialog], [role=menu], [role=listbox], [data-studio-chat]")) return;
      const { card, bar, node, preview, selection } = latest.current, close = card ?? bar ?? node ?? preview ?? selection;
      if (!close) return;
      event.preventDefault();
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
