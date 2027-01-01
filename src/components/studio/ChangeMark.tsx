import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import type { Camera } from "@/lib/studio/camera";
import { enlargement, type Detail } from "@/lib/studio/detail";
import type { Box, StudioLayout } from "@/lib/studio/layout";
import { markedPlaces, type MarkedPlace } from "@/lib/studio/marks";
import type { StudioTree } from "@/lib/studio/tree";

export const changedWord = ({ own }: MarkedPlace) => (own ? t("studio.mark.now") : t("studio.mark.inside"));

/** What a request that waits for a yes draws on a node: where it would act, or that it waits behind a question. */
export type AskMark = "preview" | "waiting";
export const askWord = (ask: AskMark) => t(ask === "preview" ? "studio.ask.preview" : "studio.ask.waiting");

/** On the map, what the bot just changed, or with `ask` what it asks to change: an outline with the words, never the colour
 * alone. The notice and the request say it aloud. */
export function ChangeMarks({ tree, layout, detail, nodes, open, taken, ask }: { ask?: AskMark; tree: StudioTree; layout: StudioLayout; detail: Detail; nodes: ReadonlySet<string>;
  /** The places drawn open, by key: each says it on its own card (OpenNode). */
  open?: Pick<ReadonlyMap<string, unknown>, "has">;
  /** The places where a request is drawn instead. */
  taken?: Pick<ReadonlyMap<string, unknown>, "has"> }) {
  const places = useMemo(() => markedPlaces(tree, (key) => layout.boxes.has(key), nodes), [tree, layout, nodes]);
  return [...places].filter(([key]) => !open?.has(key) && !taken?.has(key)).map(([key, place]) => <Mark key={key} at={key} ask={ask} place={place} box={layout.boxes.get(key)!} larger={enlargement(detail)} />);
}

function Mark({ at, place, box, larger, ask }: { ask?: AskMark; at: string; place: MarkedPlace; box: Box; larger: number }) {
  const own = useRef<HTMLDivElement>(null), [start, setStart] = useState<number>(), [lift, setLift] = useState(0);
  // Where the node's own words start, which its kind and what it shows decide: read from the node as it is drawn.
  useLayoutEffect(() => {
    const node = [...own.current!.closest("[data-studio-world]")?.querySelectorAll<HTMLElement>("[data-studio-node]") ?? []].find(({ dataset }) => dataset.key === at);
    const name = node?.querySelector("bdi"), all = node?.getBoundingClientRect();
    // A bot written in one line has a rounded border right under the word.
    setLift(node?.dataset.kind === "bot" && Number(node.dataset.detail) < 3 ? 2 : 0);
    if (!name || !all?.width) return;
    const text = name.getBoundingClientRect(), rtl = getComputedStyle(node!).direction === "rtl";
    setStart(Math.round((rtl ? all.right - text.right : text.left - all.left) * box.width / all.width));
  });
  const { x, y, width, height } = box, out = 3 * larger, under = 3 * larger;
  return <div ref={own} aria-hidden data-studio-changed={ask ? undefined : place.own ? "own" : "inside"} data-studio-asked={ask} className={`pointer-events-none absolute rounded-2xl border-accent motion-safe:animate-fade-in ${ask === "preview" ? "border-dashed" : ""}`}
    style={{ left: x - out, top: y - out, width: width + 2 * out, height: height + 2 * out + under, borderWidth: 2 * larger }}>
    <span className="absolute whitespace-nowrap font-semibold text-accent-text" style={{ insetInlineStart: start === undefined ? 11 * larger : start + larger, bottom: under + lift * larger, fontSize: 12 * larger, lineHeight: `${14 * larger}px` }}>{ask ? askWord(ask) : changedWord(place)}</span>
  </div>;
}

const UNDER = 8;
/** An open card the map was just taken to shows whole: its title is not under the notice of the change. */
export function clearOfNotice(host: HTMLElement, camera: Pick<Camera, "shift">, key: string): void {
  const node = [...host.querySelectorAll<HTMLElement>("[data-studio-node]")].find(({ dataset }) => dataset.key === key);
  const card = node?.querySelector("[data-studio-open]")?.getBoundingClientRect(), notice = host.querySelector("[data-studio-notice]")?.getBoundingClientRect();
  if (!card || !notice) return;
  const hidden = notice.bottom + UNDER - card.top;
  if (hidden > 0) camera.shift({ x: 0, y: hidden });
}
