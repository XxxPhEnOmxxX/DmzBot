import { CircleAlert } from "lucide-react";

import { t } from "@/lib/i18n";
import type { FlowDraft } from "@/state/flow-draft";

/** What leaving would lose, when the draft is not kept in the browser, and why. Its region is always there, so it is read out. */
export function DraftNotice({ draft: { kept, changes, problems } }: { draft: Pick<FlowDraft, "kept" | "changes" | "problems"> }) {
  const why = problems.some(({ code }) => code === "secret") ? "secret" : "notKept";
  return (
    <div role="status" data-draft-notice="">
      {!kept && changes > 0 && <p className="flex items-start gap-2 text-[13px] leading-[18px] text-ink">
        <CircleAlert size={16} aria-hidden="true" className="mt-px shrink-0 text-warning" />
        <span className="min-w-0">{t(`eventChannels.draft.${why}.${changes === 1 ? "one" : "other"}`, { count: changes })}</span>
      </p>}
    </div>
  );
}
