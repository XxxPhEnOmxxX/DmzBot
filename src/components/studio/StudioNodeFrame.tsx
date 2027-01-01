import { type CSSProperties, useId, type ReactNode } from "react";
import { MoreHorizontal, Minus } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { enlargement, writtenSize, type Detail } from "@/lib/studio/detail";
import type { Box } from "@/lib/studio/layout";
import type { StudioTree, TreeNode } from "@/lib/studio/tree";
import { STUDIO_ROOT } from "../../../shared/studio";
import { StudioPeek } from "./StudioPeek";

export interface PlacedNode {
  node: TreeNode;
  box: Box;
  detail: Detail;
  open: boolean;
  onToggle: (node: TreeNode) => void;
  /** Out of what is looked at: it fades, and stays as usable as before. */
  dim?: boolean;
  /** The computer's screen shows on it (detail.ts). */
  screen?: boolean;
  /** Left out on what cannot be selected. */
  selected?: boolean;
  /** Set on the node looked at while what it has is not drawn: the tree that tells it. */
  peek?: StudioTree;
  /** Left out on what this person can do nothing with. */
  onMenu?: (node: TreeNode, button: HTMLElement) => void;
  /** Text was typed in what it opens, and not saved. */
  draft?: boolean;
  /** A bot just changed it, or something in its closed branch: the words go inside, at the bottom (ChangeMark.tsx). */
  changed?: boolean;
  /** The one the Tab key stops at. */
  stop: boolean;
  /** Among its siblings in the tree, drawn or not. */
  position: number;
  count: number;
}

/** Where a node goes, and how large: what is inside is written at its own size and enlarged to the level's. */
export function StudioNodeFrame({ node, box, detail, open, onToggle, stop, position, count, name, toggles = node.children.length > 0, raised = false, screen = false, beside, dim = false, selected, peek, draft = false, changed = false, onMenu, children }: PlacedNode & {
  /** The node's name in words, for the button that opens its branch. */
  name: string;
  toggles?: boolean;
  /** Over the nodes around it, for what goes past its edge. */
  raised?: boolean;
  /** Buttons of its own over the face, which are no part of its name. */
  beside?: ReactNode;
  children: ReactNode;
}) {
  const large = node.kind === "bot" && detail > 2, { width, height } = writtenSize(node, detail, screen), face = useId(), described = useId(), branch = node.children.length > 0;
  const outward = node.side === "left" ? { left: -12 } : { right: -12 };
  return <div data-studio-node data-key={node.key} data-kind={node.kind} data-detail={detail}
    role="treeitem" tabIndex={stop ? 0 : -1} aria-labelledby={face} aria-level={node.level} aria-posinset={position} aria-setsize={count} aria-expanded={branch ? open : undefined} aria-keyshortcuts={branch ? "Shift+Enter" : undefined}
    data-team-key={node.kind === STUDIO_ROOT ? "" : undefined} data-dim={dim || undefined} data-draft={draft || undefined} aria-selected={selected} aria-describedby={peek ? described : undefined}
    className={cn("group/node absolute focus-visible:outline-none! motion-safe:animate-fade-in", (raised || peek) && "z-10")} style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
    {/* The ring goes in here, where it is enlarged like the rest: outside it would be too thin from afar. */}
    <div className={cn("rounded-xl motion-safe:transition-opacity group-focus-visible/node:outline-2 group-focus-visible/node:outline-offset-2 group-focus-visible/node:outline-focus", dim && "opacity-40", selected && "outline-2 outline-offset-2 outline-focus")} style={{ position: "absolute", left: 0, top: 0, width, height, transform: `scale(${enlargement(detail)})`, transformOrigin: "0 0" }}>
      <div id={face} data-studio-room={changed || undefined} className={cn("contents", changed && "[&>button]:pb-3.5 [&>div>button]:pb-3.5")}>{children}
        {draft && <span style={large ? undefined : node.side === "left" ? { right: "100%" } : { left: "100%" }} className={cn("pointer-events-none absolute whitespace-nowrap", large ? "-bottom-2.5 start-3" : "top-1/2 mx-2 -translate-y-1/2", "rounded-full border border-hairline bg-control px-1.5 text-ink", NODE_NOTE)}>{t("studio.draft")}</span>}
      </div>
      {beside}
      {peek && <StudioPeek id={described} tree={peek} node={node} />}
      {onMenu && <button type="button" tabIndex={-1} data-studio-more aria-haspopup="menu" aria-label={t("studio.actionsOf", { name })} title={t("studio.actionsOf", { name })} onClick={(event) => onMenu(node, event.currentTarget)}
        className={cn("absolute flex size-6 items-center justify-center rounded-full border border-hairline bg-control text-ink-secondary hover:bg-raised-hover hover:text-ink touch:before:absolute touch:before:-inset-2", detail < 3 && node.kind === "bot" ? "-end-2 -top-3.5" : "-top-3 end-3", !selected && "opacity-0 group-hover/node:opacity-100 group-focus-within/node:opacity-100 touch:opacity-100")}>
        <MoreHorizontal size={14} aria-hidden />
      </button>}
      {toggles && <button type="button" tabIndex={-1} aria-expanded={open} aria-label={open ? t("studio.close", { name }) : t("studio.open", { name, count: node.children.length })}
        onClick={() => onToggle(node)} style={outward}
        className="absolute top-1/2 flex h-6 min-w-6 -translate-y-1/2 items-center justify-center rounded-full border border-hairline bg-control px-1 text-[12px] leading-none tabular-nums text-ink-secondary hover:bg-raised-hover hover:text-ink touch:before:absolute touch:before:-inset-2">
        {open ? <Minus size={12} aria-hidden /> : node.children.length}
      </button>}
    </div>
  </div>;
}

/** The face of a node that can be chosen. Like every button in a node, it is not a stop of Tab: the node is. */
export function NodeFace({ onClick, className, children, title, label, expanded, style }: {
  onClick: () => void; className?: string; children: ReactNode; title?: string; label?: string; expanded?: boolean; style?: CSSProperties;
}) {
  return <button type="button" tabIndex={-1} onClick={onClick} title={title} aria-label={label} aria-expanded={expanded} style={style}
    className={cn("flex size-full min-w-0 cursor-pointer items-center text-start text-ink", className)}>{children}</button>;
}

export const NODE_NOTE = "text-[12px] leading-4";
