import { Children, useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

/** The technical part of a screen, collapsed until the person opens it. `openFor` opens it when a search, a link or a
 * notice points inside; `anchor` is the block name they look for. Nothing is saved, and without children nothing shows. */
export function Details({ anchor, openFor = false, children }: { anchor?: string; openFor?: boolean; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(openFor);
  const [asked, setAsked] = useState(openFor);
  if (asked !== openFor) {
    setAsked(openFor);
    if (openFor) setOpen(true);
  }
  if (!Children.toArray(children).some((child) => child !== "")) return null;
  return (
    <div data-settings-block={anchor} className="min-w-0 scroll-mt-4">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="flex min-h-7 items-center gap-1 rounded-md text-[13px] leading-[18px] text-ink-secondary transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none touch:min-h-11">
        {t("details.title")}
        <ChevronRight size={12} aria-hidden="true" className={cn("shrink-0 text-ink-tertiary transition-transform duration-150 motion-reduce:transition-none rtl:-scale-x-100", open && "rotate-90")} />
      </button>
      <div id={id} hidden={!open} className="pt-2">{children}</div>
    </div>
  );
}
