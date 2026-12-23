import { Minus, Plus } from "lucide-react";
import { t } from "@/lib/i18n";
import type { CanvasView } from "./useCanvasView";

const iconButton = "flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-control hover:text-ink focus-visible:outline-2 focus-visible:outline-accent";

export function CanvasZoom({ canvas: { view, zoom, fit }, fitLabel, fitHint }: { canvas: CanvasView; fitLabel: string; fitHint: string }) {
  return <div className="pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-xl border border-hairline/60 bg-panel p-1 shadow-sm">
    <button className={iconButton} aria-label={t("canvas.zoomOut")} onClick={() => zoom(1 / 1.2)}><Minus size={15} /></button>
    <button className="min-w-12 rounded-md px-1 py-2 text-[11px] tabular-nums text-ink-secondary hover:bg-control" aria-label={fitLabel} title={fitHint} onClick={fit}>{Math.round(view.scale * 100)}%</button>
    <button className={iconButton} aria-label={t("canvas.zoomIn")} onClick={() => zoom(1.2)}><Plus size={15} /></button>
  </div>;
}
