import { Fragment } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { wayTo } from "@/lib/studio/focus";
import type { StudioTree } from "@/lib/studio/tree";
import { nodeName } from "./families";

/** The way from the company to the place looked at; each part of it takes the map there. */
export function FocusPath({ tree, focus, onGo }: { tree: StudioTree; focus: string; onGo: (key: string) => void }) {
  return <nav data-studio-path aria-label={t("studio.path")} className="flex min-w-0 flex-wrap items-center gap-0.5 text-[13px] leading-[18px]">
    {wayTo(tree, focus).map((key) => {
      const name = nodeName(tree, tree.nodes.get(key)!), here = key === focus;
      return <Fragment key={key}>
        {key !== tree.root && <ChevronRight size={12} aria-hidden className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />}
        <button type="button" onClick={() => onGo(key)} aria-current={here || undefined} title={name}
          className={cn("max-w-[200px] truncate rounded-md px-1.5 py-1 hover:bg-ink/[0.06] touch:py-[11px]", here ? "font-medium text-ink" : "text-ink-secondary hover:text-ink")}><bdi>{name}</bdi></button>
      </Fragment>;
    })}
  </nav>;
}
