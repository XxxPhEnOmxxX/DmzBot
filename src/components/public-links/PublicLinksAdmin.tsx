// Every public link of this server, for whoever manages it (ADR 0026): what is public, who approved it and how much it was
// visited. They may open one and take it down, nothing else: a page stays its person's.
import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Loader2 } from "lucide-react";
import type { PublicLinksAdmin as Admin } from "../../../shared/published-page";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { serverErrorText } from "@/lib/server-error";
import { api, ApiError } from "@/state/api";
import { ConfirmDialog } from "../ConfirmDialog";
import { SECTION_TITLE } from "../published-apps/LocalAppsSection";
import { readPublicLink } from "./public-link-state";
import { linkAddress, linkDate } from "./validity";

type Link = Admin["links"][number];

function stateText(link: Link): string {
  if (link.state === "off") return t("publicLink.state.off");
  if (link.state === "expired") return t("publicLink.state.expired", { date: linkDate(link.expiresAt!) });
  return link.expiresAt ? t("publicLink.state.publicUntil", { date: linkDate(link.expiresAt) }) : t("publicLink.state.publicNoDate");
}

function facts(link: Link): string {
  return [
    link.botName,
    link.approvedByName && t("publicLink.admin.approvedBy", { name: link.approvedByName }),
    t("publicLink.visits", { count: link.visits ?? 0 }),
    link.lastVisitAt && t("publicLink.admin.lastVisit", { date: linkDate(link.lastVisitAt) }),
  ].filter(Boolean).join(" · ");
}

export function PublicLinksAdmin() {
  const [links, setLinks] = useState<Link[] | null>(null);
  const [problem, setProblem] = useState("");
  const [taking, setTaking] = useState<Link | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setLinks((await api<Admin>("/api/server/public-links")).links);
    } catch {
      setProblem(t("publicLink.admin.loadFailed"));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const takeDown = async (link: Link) => {
    setBusy(true);
    setProblem("");
    try {
      await api(`/api/server/public-links/${link.pageId}`, { method: "DELETE" });
    } catch (error) {
      setProblem(serverErrorText(error instanceof ApiError ? error.body : null, t("publicLink.failed")));
    }
    await load();
    await readPublicLink(link.pageId);
    setBusy(false);
    setTaking(null);
  };

  return (
    <section data-public-links aria-labelledby="public-links-title">
      <h2 id="public-links-title" className={`${SECTION_TITLE} mb-3`}>{t("publicLink.admin.title")}</h2>
      {problem && <p role="alert" className="mb-2 text-[13px] text-danger">{problem}</p>}
      {links?.length === 0 && <p className="text-[13px] text-ink-secondary">{t("publicLink.admin.empty")}</p>}
      {Boolean(links?.length) && (
        <ul className="divide-y divide-hairline/30 overflow-hidden rounded-2xl border border-hairline/40 bg-card">
          {links!.map((link) => (
            <li key={link.pageId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-[13px]">
              <div className="min-w-0 flex-1 basis-64">
                <p dir="auto" className="truncate text-[14px] font-medium text-ink" title={link.title}>{link.title}</p>
                <p className="text-ink">{stateText(link)}</p>
                <p dir="auto" className="text-ink-secondary">{facts(link)}</p>
              </div>
              <div className="flex items-center gap-1.5">
                {link.state === "public" && link.path && (
                  <button type="button" className="ui-button ui-button-md" onClick={() => void openExternalLink(linkAddress(link.path!)).catch(() => undefined)}>
                    <ArrowUpRight size={14} aria-hidden="true" />{t("chat.page.open")}
                  </button>
                )}
                <button type="button" className="ui-button ui-button-md" disabled={busy} onClick={() => setTaking(link)}>
                  {busy && taking?.pageId === link.pageId && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}{t("publicLink.remove")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={taking !== null}
        title={t("publicLink.remove")}
        body={t("publicLink.admin.removeBody", { name: taking?.title ?? "" })}
        confirmLabel={t("publicLink.remove")}
        pending={busy}
        onCancel={() => setTaking(null)}
        onConfirm={() => taking && void takeDown(taking)}
      />
    </section>
  );
}
