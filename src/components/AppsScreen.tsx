import { useEffect, useRef } from "react";
import { X } from "lucide-react";

import { useIdentity } from "@/identity/use-identity";
import { glassPopupFrameStyle } from "@/lib/glass-popup";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import { useStoreDispatch } from "@/state/store-select";
import { EmailCard } from "./EmailCard";
import { GithubAppCard } from "./github/GithubAppCard";
import { MyConnections } from "./MyConnections";
import { PluginsPanel } from "./PluginsPanel";

/** The Apps page: who manages connectors gets the whole panel. Anyone else, or whoever /me has not named, gets only what
 * is theirs to use, and asks the server nothing it would refuse. */
export function AppsScreen() {
  const identity = useIdentity();
  const manages = useCan("connectors.manage");
  // Waited for, so the whole panel doesn't start its reads for someone the answer then turns away.
  if (identity.status === "loading" && !identity.failed) return null;
  return manages === true ? <PluginsPanel /> : <OwnAppsPanel />;
}

function OwnAppsPanel() {
  const dispatch = useStoreDispatch();
  const connects = useCan("connections.own");
  const dialog = useRef<HTMLDivElement>(null);
  const close = () => dispatch({ type: "togglePlugins", open: false });
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => Array.from(
      dialog.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [],
    ).filter((element) => element.getClientRects().length > 0);
    (focusable()[0] ?? dialog.current)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); dispatch({ type: "togglePlugins", open: false }); return; }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items.at(-1);
      const inside = items.some((element) => element === document.activeElement);
      if (!inside || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        ((event.shiftKey ? last : first) ?? dialog.current)?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); opener?.focus(); };
  }, [dispatch]);
  return (
    <div className="glass-popup-frame" style={glassPopupFrameStyle()} onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div aria-hidden="true" className="glass-scrim pointer-events-none absolute inset-0" />
      <div ref={dialog} data-tour="apps-panel" role="dialog" data-look="dialog" aria-modal="true" aria-labelledby="plugins-title" tabIndex={-1}
        className="glass-surface glass-popup animate-pop-in relative flex max-w-[780px] flex-col overflow-hidden rounded-2xl">
        <header className="flex items-center justify-between gap-3 px-5 pb-4 pt-5 sm:px-7 sm:pt-6">
          <h2 id="plugins-title" className="text-[20px] font-semibold leading-7 tracking-[-0.01em] text-ink">{t("apps.title")}</h2>
          <button data-tour="apps-close" onClick={close} aria-label={t("connectors.closeAria")}
            className="flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink">
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-7 sm:px-7">
          {connects !== false ? <MyConnections standalone /> : <p className="text-[13px] leading-5 text-ink-secondary">{t("connectors.adminOnly")}</p>}
          {connects !== false && <div className="mt-4 flex flex-col gap-2"><EmailCard /><GithubAppCard /></div>}
        </div>
      </div>
    </div>
  );
}
