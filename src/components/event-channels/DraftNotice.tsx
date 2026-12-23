import { CircleAlert } from "lucide-react";

import { t } from "@/lib/i18n";
import type { FlowDraft } from "@/state/flow-draft";

/** What leaving would lose, when the browser could not keep the draft. Its region is always there, so it is read out. */
export function DraftNotice({ draft: { kept, changes } }: { draft: Pick<FlowDraft, "kept" | "changes"> }) {
  return (
    <div role="status" data-draft-notice="">
      {!kept && changes > 0 && <p className="flex items-start gap-2 text-[13px] leading-[18px] text-ink">
        <CircleAlert size={16} aria-hidden="true" className="mt-px shrink-0 text-warning" />
        <span className="min-w-0">{t(changes === 1 ? "eventChannels.draft.notKept.one" : "eventChannels.draft.notKept.other", { count: changes })}</span>
      </p>}
    </div>
  );
}
