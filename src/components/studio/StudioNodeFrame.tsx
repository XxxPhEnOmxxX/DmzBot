import type { ReactNode } from "react";
import { Minus } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { enlargement, writtenSize, type Detail } from "@/lib/studio/detail";
import type { Box } from "@/lib/studio/layout";
import type { TreeNode } from "@/lib/studio/tree";

export interface PlacedNode {
  node: TreeNode;
  box: Box;
  detail: Detail;
  open: boolean;
  onToggle: (node: TreeNode) => void;
}

/** Where a node goes, and how large: what is inside is written at its own size and enlarged to the level's. */
export function StudioNodeFrame({ node, box, detail, open, onToggle, name, toggles = node.children.length > 0, raised = false, children }: PlacedNode & {
  /** The node's name in words, for the button that opens its branch. */
  name: string;
  toggles?: boolean;
  /** Over the nodes around it, for what goes past its edge. */
  raised?: boolean;
  children: ReactNode;
}) {
  const { width, height } = writtenSize(node, detail);
  const outward = node.side === "left" ? { left: -12 } : { right: -12 };
  return <div data-studio-node data-key={node.key} data-kind={node.kind} data-detail={detail}
    className={cn("absolute motion-safe:animate-fade-in", raised && "z-10")} style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
    <div className="relative" style={{ width, height, transform: `scale(${enlargement(detail)})`, transformOrigin: "0 0" }}>
      {children}
      {toggles && <button type="button" aria-expanded={open} aria-label={open ? t("studio.close", { name }) : t("studio.open", { name, count: node.children.length })}
        onClick={() => onToggle(node)} style={outward}
        className="absolute top-1/2 flex h-6 min-w-6 -translate-y-1/2 items-center justify-center rounded-full border border-hairline bg-control px-1 text-[12px] leading-none tabular-nums text-ink-secondary hover:bg-raised-hover hover:text-ink touch:before:absolute touch:before:-inset-2">
        {open ? <Minus size={12} aria-hidden /> : node.children.length}
      </button>}
    </div>
  </div>;
}

/** The face of a node that can be chosen. */
export function NodeFace({ onClick, className, children, title, label, expanded }: {
  onClick: () => void; className?: string; children: ReactNode; title?: string; label?: string; expanded?: boolean;
}) {
  return <button type="button" onClick={onClick} title={title} aria-label={label} aria-expanded={expanded}
    className={cn("flex size-full min-w-0 cursor-pointer items-center text-start text-ink", className)}>{children}</button>;
}

export const NODE_NOTE = "text-[12px] leading-4";
