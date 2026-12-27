import { useEffect, useId, useRef } from "react";
import { CircleAlert, Minus, Plus, type LucideIcon } from "lucide-react";
import type { StudioImpactLine } from "../../../shared/studio";
import { t } from "@/lib/i18n";
import type { Asking } from "./use-studio-changes";

function Lines({ icon: Icon, tone, title, lines }: { icon: LucideIcon; tone: string; title: string; lines: readonly StudioImpactLine[] }) {
  if (!lines.length) return null;
  return <section className="mt-3">
    <h3 className="text-[13px] font-medium leading-[18px] text-ink">{title}</h3>
    <ul className="mt-1 space-y-1">
      {lines.map(({ text }, at) => <li key={at} className="flex gap-2 text-[13px] leading-[18px] text-ink-secondary"><Icon size={14} aria-hidden className={`mt-0.5 shrink-0 ${tone}`} /><span className="min-w-0 break-words">{text}</span></li>)}
    </ul>
  </section>;
}

/** What a move would change, with the server's words, and the yes to it. Over the map, which stays usable. */
export function MovePreview({ name, to, preview, error, sending, onApply, onCancel }: Pick<Asking, "preview" | "error" | "sending"> & {
  name: string;
  /** The name of the unit, or null for none. */
  to: string | null;
  onApply: () => void;
  onCancel: () => void;
}) {
  const card = useRef<HTMLDivElement>(null), title = useId(), leave = useRef(onCancel);
  leave.current = onCancel;
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null, own = card.current!;
    own.focus({ preventScroll: true });
    // Taken before the selection's own Escape (useEscapeLayers), wherever the focus went meanwhile.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      leave.current();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const lost = document.activeElement === document.body || document.activeElement === null || own.contains(document.activeElement);
      if (lost && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return <div ref={card} role="dialog" tabIndex={-1} aria-labelledby={title} aria-busy={sending || !preview} data-studio-move
    className="absolute inset-x-0 bottom-4 z-30 mx-auto flex max-h-[min(70%,440px)] w-[calc(100%-2rem)] max-w-[420px] flex-col rounded-2xl border border-hairline bg-menu text-ink shadow-xl outline-none motion-safe:animate-fade-in">
    <div className="min-h-0 overflow-y-auto px-5 pt-4">
      <h2 id={title} className="text-[15px] font-semibold leading-5">{to === null ? t("studio.move.titleOut", { name }) : t("studio.move.title", { name, unit: to })}</h2>
      {error && <p role="alert" className="mt-2 flex gap-2 text-[13px] leading-[18px]"><CircleAlert size={14} aria-hidden className="mt-0.5 shrink-0 text-warning" /><span className="min-w-0 break-words">{error}</span></p>}
      {preview ? <div aria-live="polite">
        {preview.lines.map((line, at) => <p key={at} className="mt-2 break-words text-[13px] leading-[18px] text-ink-secondary">{line}</p>)}
        <Lines icon={Plus} tone="text-success" title={t("studio.move.gains")} lines={preview.gains} />
        <Lines icon={Minus} tone="text-warning" title={t("studio.move.losses")} lines={preview.losses} />
        {preview.stays && <p className="mt-3 text-[13px] leading-[18px] text-ink-secondary">{preview.stays}</p>}
        {preview.hidden && <p className="mt-3 text-[13px] leading-[18px] text-ink-secondary">{t("studio.move.hidden")}</p>}
        {!preview.undoable && <p className="mt-3 text-[13px] leading-[18px] text-ink-secondary">{t("studio.move.final")}</p>}
      </div> : <p role="status" className="mt-2 text-[13px] leading-[18px] text-ink-secondary">{t("studio.move.asking")}</p>}
    </div>
    <div className="flex shrink-0 justify-end gap-2 px-5 pb-4 pt-4">
      <button type="button" onClick={onCancel} disabled={sending} className="ui-button">{t("common.cancel")}</button>
      <button type="button" onClick={onApply} disabled={sending || !preview} className="ui-button ui-button-primary">{t("studio.move.apply")}</button>
    </div>
  </div>;
}
