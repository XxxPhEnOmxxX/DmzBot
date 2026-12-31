import { useEffect, useId, useRef, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { PreviewBody } from "./PreviewBody";
import type { Asking } from "./use-studio-changes";

/** What a move would change, with the server's words, and the yes to it. At the foot of the map, which stays usable. */
export function MovePreview({ title: asked, applyLabel = t("studio.move.apply"), name, to, preview, error, sending, onApply, onCancel, tall = false, plain = false, children }: Pick<Asking, "preview" | "error" | "sending"> & {
  /** The question, of what is no move. */
  title?: string;
  applyLabel?: string;
  /** A question that changes nothing here: nothing is previewed. */
  plain?: boolean;
  /** For a question with terms to fill in. */
  tall?: boolean;
  name: string;
  /** The name of the unit, or null for none. */
  to: string | null;
  onApply: () => void;
  onCancel: () => void;
  children?: ReactNode;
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

  return <div ref={card} role="dialog" tabIndex={-1} aria-labelledby={title} aria-busy={sending || (!plain && !preview)} data-studio-move
    className={`flex ${tall ? "max-h-[640px]" : "max-h-[440px]"} min-h-0 w-full max-w-[420px] flex-col rounded-2xl border border-hairline bg-menu text-ink shadow-xl outline-none motion-safe:animate-fade-in`}>
    <div className="min-h-0 overflow-y-auto px-5 pt-4">
      <h2 id={title} className="text-[15px] font-semibold leading-5">{asked ?? (to === null ? t("studio.move.titleOut", { name }) : t("studio.move.title", { name, unit: to }))}</h2>
      {!plain && <PreviewBody preview={preview} error={error} />}
      {children}
    </div>
    <div className="flex shrink-0 justify-end gap-2 px-5 pb-4 pt-4">
      <button type="button" onClick={onCancel} disabled={sending} className="ui-button">{t("common.cancel")}</button>
      <button type="button" onClick={onApply} disabled={sending || (!plain && !preview)} className="ui-button ui-button-primary">{applyLabel}</button>
    </div>
  </div>;
}
