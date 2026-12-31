import { useEffect, useId, useRef } from "react";
import { t } from "@/lib/i18n";
import { PreviewBody } from "../PreviewBody";
import type { Asking } from "../use-studio-changes";

/** What a change would do, inside the node, right under what was changed, and the yes to it. */
export function InlinePreview({ title, applyLabel = t("studio.move.apply"), danger, finalSaid, preview, error, sending, onApply, onCancel }: Pick<Asking, "preview" | "error" | "sending"> & { title: string; applyLabel?: string; /** The yes destroys something. */ danger?: boolean; finalSaid?: boolean; onApply: () => void; onCancel: () => void }) {
  const own = useRef<HTMLDivElement>(null), name = useId();
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null, card = own.current!;
    card.focus({ preventScroll: true });
    card.scrollIntoView?.({ block: "nearest" });
    return () => {
      const lost = document.activeElement === document.body || document.activeElement === null || card.contains(document.activeElement);
      if (lost && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  // It grows when the answer comes, and its buttons are at the end.
  const told = preview !== null;
  useEffect(() => { if (told) own.current!.scrollIntoView?.({ block: "nearest" }); }, [told]);
  return <div ref={own} role="group" tabIndex={-1} aria-labelledby={name} aria-busy={sending || !preview} data-studio-inline-preview
    onKeyDown={(event) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
      event.preventDefault();
      onCancel();
    }}
    className="mt-2 rounded-xl border border-hairline bg-card p-3 text-ink outline-none motion-safe:animate-fade-in">
    <h3 id={name} className="text-[13px] font-semibold leading-[18px]">{title}</h3>
    <PreviewBody preview={preview} error={error} finalSaid={finalSaid} />
    <div className="mt-3 flex justify-end gap-2">
      <button type="button" onClick={onCancel} disabled={sending} className="ui-button ui-button-sm">{t("common.cancel")}</button>
      <button type="button" onClick={onApply} disabled={sending || !preview} className={`ui-button ui-button-sm ${danger ? "border-transparent bg-danger text-white hover:brightness-110" : "ui-button-primary"}`}>{applyLabel}</button>
    </div>
  </div>;
}
