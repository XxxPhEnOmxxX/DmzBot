import { useEffect, useState } from "react";
import { CircleAlert, X } from "lucide-react";
import { t } from "@/lib/i18n";
import type { Notice } from "./use-studio-changes";

const SHOWN_MS = 10_000;

/** What was just done on the map, with its undo, or why it was not done. It stays while the pointer or the focus is on it. */
export function UndoNotice({ text, change, failed, sending = false, onUndo, onDone }: Omit<Notice, "key"> & { onUndo: () => void; onDone: () => void }) {
  const [over, setOver] = useState(false), [inside, setInside] = useState(false), kept = over || inside || sending;
  useEffect(() => {
    if (kept) return;
    const timer = setTimeout(onDone, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [kept, onDone]);
  return <div role={failed ? "alert" : "status"} data-studio-notice onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} onFocus={() => setInside(true)} onBlur={() => setInside(false)}
    className="absolute inset-x-0 bottom-4 z-20 mx-auto flex w-fit max-w-[min(420px,calc(100%-2rem))] items-center gap-2 rounded-xl border border-hairline bg-menu py-2 pe-2 ps-3.5 text-[13px] leading-[18px] text-ink shadow-lg motion-safe:animate-fade-in">
    {failed && <CircleAlert size={14} aria-hidden className="shrink-0 text-warning" />}
    <span className="min-w-0 break-words">{text}</span>
    {change !== undefined && <button type="button" onClick={onUndo} disabled={sending} className="shrink-0 rounded-md px-2 py-1 font-medium text-accent-text hover:bg-ink/[0.06] disabled:opacity-50 touch:py-2.5">{t("common.undo")}</button>}
    <button type="button" onClick={onDone} aria-label={t("common.close")} title={t("common.close")} className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><X size={14} aria-hidden /></button>
  </div>;
}
