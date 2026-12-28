import { useEffect, useRef, type ReactNode, type Ref } from "react";
import { ArrowLeft } from "lucide-react";
import { BELOW_MD, PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";

// The page a Tools entry opens in place of the chat (Automations and its calendar, Published apps): one header with
// Back, the title and the page's own controls, over the page's body.

export const TOOL_PAGE_TITLE = "mr-1 text-[18px] font-semibold tracking-tight text-ink";

export function ToolPage({ label, children }: { label?: string; children: ReactNode }) {
  return <main aria-label={label} className="flex h-full min-w-0 flex-1 flex-col bg-app animate-workspace-in">{children}</main>;
}

/** The page's Back button, which gets the focus as the page opens; where the page has none, the phone's corner button,
 * which goes back in its place unless the bot list is open over the page. */
export function useBackFocus() {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { (back.current ?? document.querySelector<HTMLElement>('[data-phone-corner]:not([aria-expanded="true"])'))?.focus({ preventScroll: true }); }, []);
  return back;
}

/** `besideSidebar` is false while the page has the whole window (the calendar), so the title does not leave room for
 * the phone's corner button. `leavesPage`: Back leaves the page, as that button does, so only one of them shows. */
export function ToolPageHeader({ backLabel, onBack, backRef, besideSidebar = true, leavesPage = false, children }: {
  backLabel: string;
  onBack: () => void;
  backRef?: Ref<HTMLButtonElement>;
  besideSidebar?: boolean;
  leavesPage?: boolean;
  children: ReactNode;
}) {
  // The corner button shows below md and goes back in the phone layout: the arrow stays wherever either fails.
  const phone = useMediaQuery(PHONE_LAYOUT), belowMd = useMediaQuery(BELOW_MD);
  return (
    <header className={`shrink-0 border-b border-hairline/35 bg-app py-3 pr-4 ${besideSidebar ? "pl-14 md:pl-4" : "pl-4"}`}>
      <div className="flex flex-wrap items-center gap-2">
        {!(leavesPage && phone && belowMd) && <button type="button" ref={backRef} onClick={onBack} aria-label={backLabel} title={backLabel} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-raised hover:text-ink"><ArrowLeft size={18} /></button>}
        {children}
      </div>
    </header>
  );
}

export function ToolPageActions({ children }: { children: ReactNode }) {
  return <div className="ml-auto flex flex-wrap items-center justify-end gap-3">{children}</div>;
}
