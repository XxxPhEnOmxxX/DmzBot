import { useEffect, useId, useRef } from "react";
import { t } from "@/lib/i18n";
import { PreviewBody } from "./PreviewBody";
import type { Asking } from "./use-studio-changes";

/** What a move would change, with the server's words, and the yes to it. At the foot of the map, which stays usable. */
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
    className="flex max-h-[440px] min-h-0 w-full max-w-[420px] flex-col rounded-2xl border border-hairline bg-menu text-ink shadow-xl outline-none motion-safe:animate-fade-in">
    <div className="min-h-0 overflow-y-auto px-5 pt-4">
      <h2 id={title} className="text-[15px] font-semibold leading-5">{to === null ? t("studio.move.titleOut", { name }) : t("studio.move.title", { name, unit: to })}</h2>
      <PreviewBody preview={preview} error={error} />
    </div>
    <div className="flex shrink-0 justify-end gap-2 px-5 pb-4 pt-4">
      <button type="button" onClick={onCancel} disabled={sending} className="ui-button">{t("common.cancel")}</button>
      <button type="button" onClick={onApply} disabled={sending || !preview} className="ui-button ui-button-primary">{t("studio.move.apply")}</button>
    </div>
  </div>;
}
