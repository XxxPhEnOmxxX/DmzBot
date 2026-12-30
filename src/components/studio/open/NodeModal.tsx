import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, X } from "lucide-react";
import { t } from "@/lib/i18n";
import { useKeepFocusInside, useModalDialog } from "@/hooks/use-modal-dialog";
import { usePhoneLayer } from "@/lib/phone-layers";

export interface ModalStep { title: string; body: ReactNode; /** Its buttons. */ foot?: ReactNode }

const Inside = createContext(false);

/** The one window of a node, for a long text, several fields or a long list. A question over it is not a second window but
 * one more step: the last of `steps` shows, the ones before it wait as they were, and Back or Escape returns. */
export function NodeModal({ steps, onBack, onClose }: { steps: readonly ModalStep[]; /** Takes the last step off. */ onBack?: () => void; onClose: () => void }) {
  if (useContext(Inside)) throw new Error("a NodeModal inside another: make it one of its steps");
  const own = useRef<HTMLDivElement>(null), title = useId(), last = steps.length - 1, back = last > 0 ? onBack : undefined;
  // It comes out of what opened it.
  const [origin] = useState(() => {
    const from = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement.getBoundingClientRect() : null;
    return from ? { x: from.left + from.width / 2 - innerWidth / 2, y: from.top + from.height / 2 - innerHeight / 2 } : { x: 0, y: 0 };
  });
  useModalDialog(own, back ?? onClose);
  usePhoneLayer(3, true, back ?? onClose);
  useKeepFocusInside(own);

  const focused = useRef<(HTMLElement | null)[]>([]), before = useRef(last);
  useLayoutEffect(() => {
    if (before.current === last) return;
    const returning = last < before.current ? focused.current[last] : null;
    before.current = last;
    focused.current.length = last;
    (returning?.isConnected ? returning : own.current!).focus({ preventScroll: true });
  }, [last]);
  useEffect(() => {
    const card = own.current!, keep = ({ target }: FocusEvent) => { if (target !== card) focused.current[last] = target as HTMLElement; };
    card.addEventListener("focusin", keep);
    return () => card.removeEventListener("focusin", keep);
  }, [last]);

  const small = "flex size-8 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10";
  return createPortal(<Inside.Provider value>
    <div className="ui-scrim fixed inset-0 z-50 flex items-center justify-center p-4 max-sm:p-0 motion-reduce:animate-none" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={own} role="dialog" aria-modal="true" aria-labelledby={title} tabIndex={-1} data-studio-modal style={{ transformOrigin: `calc(50% + ${origin.x}px) calc(50% + ${origin.y}px)` }}
        className="ui-modal flex max-h-[min(720px,calc(100dvh-2rem))] w-full max-w-[640px] flex-col text-ink shadow-2xl outline-none animate-pop-in motion-reduce:animate-none max-sm:h-dvh max-sm:max-h-none max-sm:rounded-none">
        <div className="flex shrink-0 items-center gap-1 py-3 pe-3 ps-5">
          {back && <button type="button" onClick={back} aria-label={t("studio.step.back")} title={t("studio.step.back")} className={`${small} -ms-2`}><ArrowLeft size={16} aria-hidden className="rtl:-scale-x-100" /></button>}
          <h2 id={title} className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-5"><bdi>{steps[last]!.title}</bdi></h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} title={t("common.close")} className={small}><X size={16} aria-hidden /></button>
        </div>
        {steps.map(({ body, foot }, at) => <div key={at} hidden={at !== last} className={at === last ? "flex min-h-0 flex-1 flex-col" : undefined}>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 text-[14px] leading-5">{body}</div>
          {foot && <div className="flex shrink-0 flex-wrap justify-end gap-2 px-5 pb-4 pt-1">{foot}</div>}
        </div>)}
      </div>
    </div>
  </Inside.Provider>, document.body);
}
