import type { PointerEvent } from "react";
import { Ban, Spline } from "lucide-react";
import { t } from "@/lib/i18n";
import { enlargement, type Detail } from "@/lib/studio/detail";
import type { Box, StudioLayout } from "@/lib/studio/layout";
import type { StudioTree } from "@/lib/studio/tree";
import type { Pull } from "./use-link-drag";

/** Where a line is pulled from, on the node in focus. For the pointer only: the keyboard and a finger have the menu. */
export function LinkHandle({ box, detail, onPointerDown }: { box: Box; detail: Detail; onPointerDown: (event: PointerEvent<HTMLElement>) => void }) {
  return <span aria-hidden data-studio-linker title={t("studio.link.pull")} onPointerDown={onPointerDown}
    className="absolute flex size-6 cursor-crosshair items-center justify-center rounded-full bg-accent text-accent-ink shadow pointer-coarse:hidden"
    style={{ left: box.x + box.width, top: box.y + box.height, transform: `scale(${enlargement(detail)}) translate(-50%, -50%)`, transformOrigin: "0 0" }}>
    <Spline size={13} />
  </span>;
}

const centre = ({ x, y, width, height }: Box) => ({ x: x + width / 2, y: y + height / 2 });
/** The middle of the side of a box that faces a point, so that the line crosses no name. */
const side = (box: Box, to: { x: number }) => ({ x: to.x > centre(box).x ? box.x + box.width : box.x, y: centre(box).y });

/** The line being pulled, and after it the link that waits for a yes: dashed, since it lets nothing through yet. */
export function LinkGhost({ tree, layout, detail, pull, linking }: { tree: StudioTree; layout: StudioLayout; detail: Detail; pull: Pull | null; linking: { from: string; to: string } | null }) {
  const boxOf = (id: string) => (tree.places.get(id) ?? []).flatMap((key) => layout.boxes.get(key) ?? [])[0];
  const from = pull ? layout.boxes.get(pull.from) : linking && boxOf(linking.from);
  if (!from) return null;
  const onto = pull ? (pull.over !== null && pull.target?.allowed ? layout.boxes.get(pull.over) : undefined) : boxOf(linking!.to);
  const end = onto ? side(onto, centre(from)) : pull?.at;
  if (!end) return null;
  const to = end, a = side(from, to), middle = (a.x + to.x) / 2, larger = enlargement(detail);
  const refused = pull?.target && !pull.target.allowed ? pull.target.reason : undefined;
  // Under the node that refuses, so that it covers no neighbour; at the pointer it would.
  const under = pull?.over != null ? layout.boxes.get(pull.over) : undefined;
  return <>
    <svg aria-hidden data-studio-link-ghost className="pointer-events-none absolute size-px overflow-visible text-accent-text" style={{ left: 0, top: 0 }} fill="none">
      <path d={`M${a.x} ${a.y}C${middle} ${a.y} ${middle} ${to.y} ${to.x} ${to.y}`} stroke="currentColor" strokeWidth={2 * larger} strokeDasharray={`${6 * larger} ${5 * larger}`} />
    </svg>
    {refused && under && <p role="status" data-studio-link-refused className="pointer-events-none absolute z-20 flex w-max max-w-[260px] items-center gap-1.5 rounded-xl border border-hairline bg-menu px-3 py-2 text-[12px] leading-4 text-ink shadow-lg"
      style={{ left: under.x, top: under.y + under.height, transform: `scale(${larger}) translate(0, 8px)`, transformOrigin: "0 0" }}>
      <Ban size={12} aria-hidden className="shrink-0 text-warning" />{refused}
    </p>}
  </>;
}
