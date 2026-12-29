import type { StudioItem } from "../../../shared/studio";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { familyLook } from "./families";
import { itemName, itemNote } from "./open/item-words";
import { NODE_NOTE, NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

/** What a node has of one kind; its items open under it. One that did not load says so, and is not shown as empty. */
export function FamilyNode({ onRetry, ...placed }: PlacedNode & { onRetry: () => void }) {
  const { node, open, onToggle } = placed, { Icon, name } = familyLook(node.name), count = node.count ?? node.children.length;
  const label = <span className="min-w-0 flex-1 truncate text-[13px] leading-[18px]"><bdi>{name}</bdi></span>;
  return <StudioNodeFrame {...placed} name={name} toggles={false}>
    {node.missing
      ? <div title={name} className="flex size-full items-center gap-2 px-2 text-ink-secondary">
        <Icon size={14} aria-hidden className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="flex">{label}</span>
          <span className={cn("flex gap-2", NODE_NOTE)}>
            <span className="truncate">{t("studio.missing")}</span>
            <button type="button" tabIndex={-1} onClick={onRetry} aria-label={t("studio.retryFamily", { name })} className="relative shrink-0 rounded-sm text-accent-text hover:underline touch:before:absolute touch:before:-inset-3">{t("studio.retry")}</button>
          </span>
        </span>
      </div>
      : <NodeFace onClick={() => onToggle(node)} title={name} expanded={open} label={open ? t("studio.close", { name }) : t("studio.open", { name, count })}
        className="gap-2 rounded-full px-2 text-ink-secondary hover:bg-ink/[0.06] hover:text-ink">
        <Icon size={14} aria-hidden className="shrink-0" />
        {label}
        <span className={cn("shrink-0 tabular-nums text-ink-tertiary", NODE_NOTE)}>{count}</span>
      </NodeFace>}
  </StudioNodeFrame>;
}

export function ItemNode({ item, from, ...placed }: PlacedNode & {
  /** Left out while only its name came. */
  item?: StudioItem;
  /** The name of where it came from, for who may know it. */
  from?: string;
}) {
  const { name } = placed.node, how = item && itemNote(item, from);
  return <StudioNodeFrame {...placed} name={name}>
    <div className="flex size-full flex-col justify-center px-2">
      <span title={name} className={cn("truncate text-[13px] leading-[18px]", item?.origin.kind === "blocked" ? "text-ink-tertiary" : "text-ink")}><bdi>{item ? itemName(item) : name}</bdi></span>
      {how && <span title={how} className={cn("truncate text-ink-secondary", NODE_NOTE)}>{how}</span>}
    </div>
  </StudioNodeFrame>;
}

export function WithheldNode(placed: PlacedNode) {
  return <StudioNodeFrame {...placed} name="">
    <p className={cn("flex size-full items-center px-2 text-ink-secondary", NODE_NOTE)}>{t("studio.withheld")}</p>
  </StudioNodeFrame>;
}
