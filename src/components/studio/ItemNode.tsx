import { AppWindow, Brain, CalendarClock, Folder, GraduationCap, Monitor, Network, RadioTower, Shapes, Webhook, Wrench, Zap, type LucideIcon } from "lucide-react";
import type { StudioItem } from "../../../shared/studio";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { NODE_NOTE, NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

const FAMILIES: Readonly<Record<string, { icon: LucideIcon; label: LocaleKey }>> = {
  mcp: { icon: Wrench, label: "studio.family.mcp" }, app: { icon: AppWindow, label: "studio.family.app" }, skill: { icon: GraduationCap, label: "studio.family.skill" },
  memory: { icon: Brain, label: "studio.family.memory" }, folder: { icon: Folder, label: "studio.family.folder" }, computer: { icon: Monitor, label: "studio.family.computer" },
  coordination: { icon: Network, label: "studio.family.coordination" }, routine: { icon: CalendarClock, label: "studio.family.routine" }, webhook: { icon: Webhook, label: "studio.family.webhook" },
  "app-event": { icon: Zap, label: "studio.family.appEvent" }, "event-channel": { icon: RadioTower, label: "studio.family.eventChannel" },
};

/** What a node has of one kind; its items open under it. One that did not load says so, and is not shown as empty. */
export function FamilyNode({ onRetry, ...placed }: PlacedNode & { onRetry: () => void }) {
  const { node, open, onToggle } = placed, known = Object.hasOwn(FAMILIES, node.name) ? FAMILIES[node.name] : undefined;
  const Icon = known?.icon ?? Shapes, name = known ? t(known.label) : node.name;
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
      : <NodeFace onClick={() => onToggle(node)} title={name} expanded={open} label={open ? t("studio.close", { name }) : t("studio.open", { name, count: node.children.length })}
        className="gap-2 rounded-full px-2 text-ink-secondary hover:bg-ink/[0.06] hover:text-ink">
        <Icon size={14} aria-hidden className="shrink-0" />
        {label}
        <span className={cn("shrink-0 tabular-nums text-ink-tertiary", NODE_NOTE)}>{node.children.length}</span>
      </NodeFace>}
  </StudioNodeFrame>;
}

const ITEM_STATE: Readonly<Record<string, LocaleKey>> = { off: "studio.state.off", disabled: "studio.state.off", paused: "studio.state.paused" };
/** A path is told by its last part; the whole of it is in the title. */
const shortName = (family: string, name: string) => (family === "folder" ? name.split(/[\\/]/).findLast(Boolean) ?? name : name);

export function ItemNode({ item, from, ...placed }: PlacedNode & {
  item: StudioItem;
  /** The name of where it came from, for who may know it. */
  from?: string;
}) {
  const { origin, state = "" } = item;
  const came = origin.kind === "own" ? t("studio.origin.own") : origin.kind === "blocked" ? t("studio.origin.blocked")
    : from ? t("studio.origin.inheritedFrom", { name: from }) : t("studio.origin.inherited");
  const how = Object.hasOwn(ITEM_STATE, state) ? `${came} · ${t(ITEM_STATE[state]!)}` : came;
  return <StudioNodeFrame {...placed} name={item.name}>
    <div className="flex size-full flex-col justify-center px-2">
      <span title={item.name} className={cn("truncate text-[13px] leading-[18px]", origin.kind === "blocked" ? "text-ink-tertiary" : "text-ink")}><bdi>{shortName(item.family, item.name)}</bdi></span>
      <span title={how} className={cn("truncate text-ink-secondary", NODE_NOTE)}>{how}</span>
    </div>
  </StudioNodeFrame>;
}

export function WithheldNode(placed: PlacedNode) {
  return <StudioNodeFrame {...placed} name="">
    <p className={cn("flex size-full items-center px-2 text-ink-secondary", NODE_NOTE)}>{t("studio.withheld")}</p>
  </StudioNodeFrame>;
}
