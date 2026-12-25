// What a waiting public page would put up (ADR 0026), before its person answers the wait: the files of the frozen copy
// and a way to open it. Drawn for the page's person alone, since the server answers nobody else.
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";

import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { serverErrorText } from "@/lib/server-error";
import { api, ApiError } from "@/state/api";
import { usePublicLink } from "../public-links/public-link-state";
import { linkAddress } from "../public-links/validity";

export function PendingPage({ page }: { page: { pageId: string; requestId: string } }) {
  const [problem, setProblem] = useState("");
  const pending = usePublicLink(page.pageId, page.requestId)?.link?.pending;
  // A later request replaced this one: allowing this wait would not put those files up.
  if (pending?.requestId !== page.requestId) return null;
  const preview = async () => {
    setProblem("");
    try {
      const shown = await api<{ path: string }>(`/api/public-links/${page.pageId}/preview`, { method: "POST" });
      await openExternalLink(linkAddress(shown.path));
    } catch (error) {
      setProblem(serverErrorText(error instanceof ApiError ? error.body : null, t("publicLink.failed")));
    }
  };
  return (
    <div className="space-y-1.5">
      <p className="text-ink-secondary">{t("publicLink.confirm.files", { count: pending.files.length })}</p>
      <ul dir="ltr" className="max-h-32 overflow-y-auto rounded-lg bg-inset px-3 py-2 font-mono text-[12px] leading-5 text-ink-secondary">
        {pending.files.map((file) => <li key={file} className="truncate" title={file}>{file}</li>)}
      </ul>
      <button type="button" onClick={() => void preview()} className="ui-button ui-button-sm"><ArrowUpRight size={14} aria-hidden="true" />{t("publicLink.confirm.preview")}</button>
      {problem && <p role="alert" className="text-[12px] text-danger">{problem}</p>}
    </div>
  );
}
