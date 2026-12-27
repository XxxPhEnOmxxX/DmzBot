import { CircleAlert, CircleCheck, CircleX, type LucideIcon } from "lucide-react";
import { t } from "@/lib/i18n";
import type { Happening, HappeningKind } from "@/lib/studio/happenings";

const ICONS: Partial<Record<HappeningKind, readonly [LucideIcon, string]>> = {
  "needs-you": [CircleAlert, "text-warning"], failed: [CircleX, "text-danger"], done: [CircleCheck, "text-success"],
};
/** The canvas scales the text: these are 12 px on the screen at the smallest zoom of levels 3 and 4. */
const FONT_PX = { 3: 16, 4: 13 } as const;

function words({ kind, text = "" }: Happening): string {
  switch (kind) {
    case "reply": return text;
    case "handed": return t("studio.balloon.handed", { name: text });
    case "needs-you": return t("studio.balloon.needsYou");
    case "failed": return t("studio.balloon.failed");
    case "done": return t("studio.balloon.done");
    case "writing": return "";
  }
}

/** Over the top edge of the node it is drawn in. From afar there is none, and the bot's mark says it alone. It is not
 * read out: the node's own name has the state, and only the node in focus announces a change. */
export function Balloon({ happening, detail }: { happening: Happening; detail: 1 | 2 | 3 | 4 }) {
  if (detail < 3) return null;
  const { kind, at } = happening, [Icon, tone] = ICONS[kind] ?? [null, ""];
  return <span key={`${kind}:${at}`} data-balloon={kind} aria-hidden="true" style={{ fontSize: `${FONT_PX[detail as 3 | 4]}px` }}
    className="popover-surface pointer-events-none absolute bottom-full start-4 z-10 mb-1 flex h-[2em] max-w-[20em] animate-msg-in items-center gap-[0.4em] rounded-full border border-hairline px-[0.8em] font-medium text-ink motion-reduce:animate-none">
    {Icon && <Icon size="1.1em" className={`shrink-0 ${tone}`} />}
    {kind === "writing"
      ? [0, 0.2, 0.4].map((delay) => <i key={delay} style={{ animationDelay: `${delay}s` }} className="size-[0.35em] animate-status-pulse rounded-full bg-ink-secondary motion-reduce:animate-none" />)
      : <span dir="auto" className="truncate">{words(happening)}</span>}
  </span>;
}
