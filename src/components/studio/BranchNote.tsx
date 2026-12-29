import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { stateWord, type Held } from "@/lib/studio/bot-state";
import { NODE_NOTE } from "./StudioNodeFrame";

/** How many bots a branch has, and how many of them wait for the person. */
export function BranchNote({ bots, needing, held }: { bots: number; needing: number; held?: Held }) {
  const waiting = needing === 1 ? t("studio.needsYouOne") : t("studio.needYou", { count: needing });
  return <span className={cn("flex min-w-0 items-center gap-2 tabular-nums text-ink-secondary", NODE_NOTE)}>
    <span className="shrink-0">{bots === 1 ? t("studio.botCountOne") : t("studio.botCount", { count: bots })}</span>
    {held && <span className="shrink-0">{stateWord(held)}</span>}
    {needing > 0 && <span className="flex min-w-0 items-center gap-1 text-ink">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning" />
      <span className="truncate" title={waiting}>{waiting}</span>
    </span>}
  </span>;
}
