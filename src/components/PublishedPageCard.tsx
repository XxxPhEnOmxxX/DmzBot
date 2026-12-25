import { useState } from "react";
import { ArrowUpRight, Check, Copy, Loader2, Lock, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useCopyFeedback } from "@/lib/copy-text";
import { usePageOpener } from "@/lib/page-open";
import { t } from "@/lib/i18n";
import { api, type Message } from "@/state/store";
import { ASK_CHIP, ASK_CHIP_IDLE } from "./AskCard";
import { PublicLinkControls } from "./public-links/PublicLinkControls";
import { usePublicLink } from "./public-links/public-link-state";

/** A page a bot published: its link, Copy link, Open and Unpublish. The link and Open both open the page (usePageOpener): never a message, a turn or a chat. */
export function PublishedPageCard({ message }: { message: Message }) {
  const card = message.publishedPage;
  const { state: copied, copy } = useCopyFeedback(card?.url ?? "");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const openPage = usePageOpener();
  const livePage = card?.state === "live" ? card.pageId : undefined;
  const openToAnyone = usePublicLink(livePage ?? null, card?.linkRequest)?.link?.state === "public";
  if (!card) return null;
  const unpublish = async () => {
    if (!card.pageId) return;
    setBusy(true);
    setFailed(false);
    try { await api(`/api/published-pages/${card.pageId}/unpublish`, { method: "POST", body: "{}" }); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  };
  return (
    <div data-published-page={card.pageId} className="w-full max-w-md overflow-hidden rounded-xl border border-hairline/40 bg-panel px-3 py-2.5 text-sm">
      <div className="flex min-w-0 items-center gap-2">
        <Lock size={16} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
        <span dir="auto" className="min-w-0 truncate font-medium text-ink" title={card.title}>{card.title}</span>
        {!openToAnyone && <span data-page-owner-only className="shrink-0 rounded-full bg-ink/[0.06] px-2 py-px text-xs text-ink-secondary">{t("chat.page.ownerOnly")}</span>}
      </div>
      {card.state === "live" && card.url && <>
        <a href={card.url} dir="ltr" onClick={(event) => { event.preventDefault(); openPage(card.url!); }}
          className="mt-1 block truncate text-[13px] text-accent-text hover:underline">{card.url}</a>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" onClick={copy} className={cn(ASK_CHIP, ASK_CHIP_IDLE)}>
            {copied === "copied" ? <Check size={14} /> : <Copy size={14} />}
            {t(copied === "copied" ? "chat.page.copied" : "chat.page.copyLink")}
          </button>
          <button type="button" onClick={() => openPage(card.url!)} className={cn(ASK_CHIP, ASK_CHIP_IDLE)}>
            <ArrowUpRight size={14} />{t("chat.page.open")}
          </button>
          <button type="button" onClick={() => void unpublish()} disabled={busy} className={cn(ASK_CHIP, ASK_CHIP_IDLE)}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />}{t("chat.page.unpublish")}
          </button>
        </div>
        {failed && <p role="alert" className="mt-1.5 text-[12px] text-danger">{t("chat.page.unpublishFailed")}</p>}
        {livePage && <PublicLinkControls pageId={livePage} className="mt-2" />}
      </>}
      {card.state === "unpublished" && <p className="mt-1 text-[13px] text-ink-secondary">{t("chat.page.unpublished")}</p>}
    </div>
  );
}
