// A page's public link, as its person handles it (ADR 0026): ask, confirm, change, take down. The server answers only the
// page's person; for anyone else, and for a page with nothing to offer, this draws nothing.
import { useState } from "react";
import { ArrowUpRight, Check, Copy, Globe, Loader2 } from "lucide-react";
import type { PublicLinkView } from "../../../shared/published-page";
import { cn } from "@/lib/cn";
import { openExternalLink } from "@/lib/app-links";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { serverErrorText } from "@/lib/server-error";
import { useCan } from "@/lib/use-permission";
import { api, ApiError } from "@/state/api";
import { ASK_CHIP, ASK_CHIP_IDLE } from "../AskCard";
import { ConfirmDialog } from "../ConfirmDialog";
import { Select } from "../Select";
import { PublicLinkDialog } from "./PublicLinkDialog";
import { readPublicLink, usePublicLink, type PublicLinkStatus } from "./public-link-state";
import { choiceDays, choicesOf, choiceValue, daysLabel, linkAddress, linkDate } from "./validity";

/** What a second gesture confirms: a new address, taking the link down, or keeping it public longer. */
type Asked = { kind: "rotate" } | { kind: "remove" } | { kind: "expiry"; days: number | null };

function statusLine(link: PublicLinkView): string {
  if (link.state === "pending") return t("publicLink.state.pending");
  if (link.state === "off") return t("publicLink.state.off");
  if (link.state === "expired") return t("publicLink.state.expired", { date: linkDate(link.expiresAt!) });
  return link.expiresAt ? t("publicLink.state.publicUntil", { date: linkDate(link.expiresAt) }) : t("publicLink.state.publicNoDate");
}

export function PublicLinkControls({ pageId, className }: { pageId: string; className?: string }) {
  const status = usePublicLink(pageId);
  return status ? <Controls pageId={pageId} status={status} className={className} /> : null;
}

function Controls({ pageId, status: { enabled, validity, link }, className }: { pageId: string; status: PublicLinkStatus; className?: string }) {
  const mayPublish = useCan("publish.create") === true;
  const [reviewing, setReviewing] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const address = link?.state === "public" && link.path ? linkAddress(link.path) : "";
  const { state: copied, copy } = useCopyFeedback(address);
  if (!link && !(enabled && mayPublish)) return null;

  const send = async (path: string, method: string, body?: unknown): Promise<boolean> => {
    setBusy(true);
    setProblem("");
    try {
      await api(`/api/public-links/${pageId}${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return true;
    } catch (error) {
      setProblem(serverErrorText(error instanceof ApiError ? error.body : null, t("publicLink.failed")));
      return false;
    } finally {
      await readPublicLink(pageId);
      setBusy(false);
    }
  };
  const ask = async (body: { days?: number | null; live?: boolean }) => {
    if (await send("", "POST", body)) setReviewing(true);
  };
  const confirm = async () => {
    if (link?.pending && await send("/confirm", "POST", { requestId: link.pending.requestId })) setReviewing(false);
  };
  const act = async (what: Asked) => {
    if (what.kind === "rotate") await send("/rotate", "POST");
    else if (what.kind === "remove") await send("", "DELETE");
    else await send("/expiry", "PUT", { days: what.days });
    setAsked(null);
  };
  const preview = async () => {
    setProblem("");
    try {
      const shown = await api<{ path: string }>(`/api/public-links/${pageId}/preview`, { method: "POST" });
      await openExternalLink(linkAddress(shown.path));
    } catch (error) {
      setProblem(serverErrorText(error instanceof ApiError ? error.body : null, t("publicLink.failed")));
    }
  };
  const changeExpiry = (days: number | null) => {
    const longer = link?.expiresAt != null && (days === null || Date.now() + days * 86_400_000 > link.expiresAt);
    if (longer) setAsked({ kind: "expiry", days });
    else void send("/expiry", "PUT", { days });
  };

  const chip = cn(ASK_CHIP, ASK_CHIP_IDLE);
  const approved = link?.path ? link : null;
  const mayChange = mayPublish && enabled && approved;
  const dialogTitle = asked?.kind === "rotate" ? t("publicLink.rotate") : asked?.kind === "remove" ? t("publicLink.remove") : t("publicLink.extend");
  return (
    // With a link it is a box of its own, named: the page's own row beside it has the same verbs.
    <div data-public-link={link?.state ?? "none"} className={cn("flex min-w-0 flex-col gap-1.5 text-[13px]", link && "rounded-xl bg-inset px-3 py-2.5", className)}>
      {!link ? (
        <div>
          <button type="button" className={chip} disabled={busy} onClick={() => void ask({})}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}{t("publicLink.create")}
          </button>
        </div>
      ) : (
        <>
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-[12px] text-ink-secondary">
            <Globe size={14} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
            <span>{t("publicLink.title")}</span>
            {approved && <span>{t("publicLink.visits", { count: approved.visits ?? 0 })}</span>}
            {approved?.live && <span>{t("publicLink.follows")}</span>}
          </p>
          <div data-public-link-status className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-ink">{statusLine(link)}</span>
            {mayChange && (
              <Select value="" disabled={busy} aria-label={t("publicLink.changeValidity")} className="w-24" size="sm"
                onChange={(event) => event.target.value && changeExpiry(choiceDays(event.target.value))}>
                <option value="" disabled>{t("publicLink.chooseValidity")}</option>
                {choicesOf(validity).map((days) => <option key={choiceValue(days)} value={choiceValue(days)}>{daysLabel(days)}</option>)}
              </Select>
            )}
          </div>
          {address && <span dir="ltr" className="block truncate text-accent-text">{address}</span>}
          {approved && link.pending && <p className="text-ink-secondary">{t("publicLink.newVersionWaiting")}</p>}
          <div className="flex flex-wrap items-center gap-1.5">
            {link.pending && mayPublish && enabled && <button type="button" className={chip} disabled={busy} onClick={() => setReviewing(true)}>{t("publicLink.review")}</button>}
            {!approved && <button type="button" className={chip} disabled={busy} onClick={() => void send("", "DELETE")}>{t("publicLink.discard")}</button>}
            {address && <>
              <button type="button" className={chip} onClick={copy}>
                {copied === "copied" ? <Check size={14} /> : <Copy size={14} />}{t(copied === "copied" ? "chat.page.copied" : "chat.page.copyLink")}
              </button>
              <button type="button" className={chip} onClick={() => void openExternalLink(address).catch(() => undefined)}>
                <ArrowUpRight size={14} />{t("chat.page.open")}
              </button>
            </>}
            {mayChange && <button type="button" className={chip} disabled={busy} onClick={() => void ask({ live: approved.live === true })}>{t("publicLink.update")}</button>}
            {mayChange && address && <button type="button" className={chip} disabled={busy} onClick={() => setAsked({ kind: "rotate" })}>{t("publicLink.rotate")}</button>}
            {approved && <button type="button" className={chip} disabled={busy} onClick={() => setAsked({ kind: "remove" })}>{t("publicLink.remove")}</button>}
          </div>
        </>
      )}
      {problem && !reviewing && <p role="alert" className="text-danger">{problem}</p>}
      {reviewing && link?.pending && (
        <PublicLinkDialog title={link.title} pending={link.pending} validity={validity} busy={busy} problem={problem}
          onChange={(next) => void ask(next)} onPreview={() => void preview()} onConfirm={() => void confirm()} onClose={() => setReviewing(false)} />
      )}
      <ConfirmDialog
        open={asked !== null}
        title={dialogTitle}
        body={asked?.kind === "rotate" ? t("publicLink.rotateBody") : asked?.kind === "remove" ? t("publicLink.removeBody")
          : t("publicLink.extendBody", { validity: daysLabel(asked?.kind === "expiry" ? asked.days : null) })}
        confirmLabel={asked?.kind === "expiry" ? t("publicLink.confirm.action") : dialogTitle}
        tone={asked?.kind === "expiry" ? "neutral" : "danger"}
        pending={busy}
        onCancel={() => setAsked(null)}
        onConfirm={() => asked && void act(asked)}
      />
    </div>
  );
}
