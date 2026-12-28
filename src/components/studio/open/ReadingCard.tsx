import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOpenNode } from "./studio-config";

/** Something to read, beside the open node it is drawn in. There is one on the whole map: another one closes it. */
export function ReadingCard({ title, note, onEdit, onClose, children }: {
  title: string;
  note?: ReactNode;
  /** Opens the window it is edited in, which takes the card's place. */
  onEdit?: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { slot, side, config, bring } = useOpenNode(), own = useRef<HTMLDivElement>(null), leave = useRef(onClose);
  leave.current = onClose;
  useLayoutEffect(() => config.reading.take(() => leave.current()), [config]);
  useEffect(() => {
    if (!slot) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null, card = own.current!;
    card.focus({ preventScroll: true });
    bring(card);
    return () => {
      const lost = document.activeElement === document.body || document.activeElement === null || card.contains(document.activeElement);
      if (lost && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [slot, bring]);
  return slot && createPortal(<div ref={own} role="region" tabIndex={-1} aria-label={title} data-studio-reading
    className={cn("absolute top-0 flex max-h-full min-h-40 w-full flex-col rounded-xl border border-hairline bg-menu text-ink shadow-xl outline-none motion-safe:animate-fade-in", side === "left" ? "right-0" : "left-0")}>
    <div className="flex shrink-0 items-center gap-1 border-b border-hairline py-1.5 pe-1.5 ps-3">
      <h3 title={title} className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-[18px]"><bdi>{title}</bdi></h3>
      {onEdit && <button type="button" className="ui-button ui-button-sm" onClick={() => { onClose(); onEdit(); }}>{t("studio.card.edit")}</button>}
      <button type="button" onClick={onClose} aria-label={t("studio.close", { name: title })} title={t("common.close")} className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><X size={14} aria-hidden /></button>
    </div>
    {note && <div className="shrink-0 px-3 pt-2 text-[12px] leading-4 text-ink-secondary">{note}</div>}
    {/* A stop of Tab, so that the keyboard scrolls it. */}
    <div tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2.5 text-[13px] leading-[19px]">{children}</div>
  </div>, slot);
}
