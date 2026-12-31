import { useMemo } from "react";
import { t } from "@/lib/i18n";
import { enlargement, type Detail } from "@/lib/studio/detail";
import type { StudioLayout } from "@/lib/studio/layout";
import { markedPlaces, type MarkedPlace } from "@/lib/studio/marks";
import type { StudioTree } from "@/lib/studio/tree";

export const changedWord = ({ own }: MarkedPlace) => (own ? t("studio.mark.now") : t("studio.mark.inside"));

/** On the map, what the bot just changed: an outline with the words, never the colour alone. The notice says it aloud. */
export function ChangeMarks({ tree, layout, detail, nodes }: { tree: StudioTree; layout: StudioLayout; detail: Detail; nodes: ReadonlySet<string> }) {
  const places = useMemo(() => markedPlaces(tree, (key) => layout.boxes.has(key), nodes), [tree, layout, nodes]);
  const larger = enlargement(detail);
  return [...places].map(([key, place]) => {
    const { x, y, width, height } = layout.boxes.get(key)!, out = 3 * larger;
    return <div key={key} aria-hidden data-studio-changed={place.own ? "own" : "inside"} className="pointer-events-none absolute rounded-2xl border-accent motion-safe:animate-fade-in"
      style={{ left: x - out, top: y - out, width: width + 2 * out, height: height + 2 * out, borderWidth: 2 * larger }}>
      <span className="absolute whitespace-nowrap font-semibold text-accent-text" style={{ insetInlineStart: 11 * larger, bottom: larger, fontSize: 12 * larger, lineHeight: `${14 * larger}px` }}>{changedWord(place)}</span>
    </div>;
  });
}
