// The tree of groups and their bots, the same on the team map and the sidebar. It is walked by keyboard as a tree is:
// up and down move, right unfolds or goes in, left folds or goes out, Home and End, Enter opens a bot or folds a group.
import { useRef, useState, type KeyboardEvent } from "react";
import { ChevronRight, Network } from "lucide-react";

import { cn } from "@/lib/cn";
import type { OrgNode } from "@/lib/org-tree";

interface TreeBot { id: string; name: string }
interface Row { key: string; name: string; level: number; parent: string | null; botId?: string; open?: boolean }

function rows(nodes: readonly OrgNode<TreeBot>[], folded: ReadonlySet<string>, level = 1, parent: string | null = null): Row[] {
  return nodes.flatMap((node) => {
    const key = `unit:${node.unit.id}`;
    const holds = node.units.length + node.bots.length > 0;
    const open = holds ? !folded.has(key) : undefined;
    return [
      { key, name: node.unit.name, level, parent, open },
      ...(open ? [
        ...rows(node.units, folded, level + 1, key),
        ...node.bots.map((bot) => ({ key: `bot:${bot.id}`, name: bot.name, level: level + 1, parent: key, botId: bot.id })),
      ] : []),
    ];
  });
}

export function GroupTree({ nodes, label, onOpen }: { nodes: readonly OrgNode<TreeBot>[]; label: string; onOpen: (botId: string) => void }) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [current, setCurrent] = useState<string | null>(null);
  const elements = useRef(new Map<string, HTMLDivElement>());
  const shown = rows(nodes, folded);
  // The one row Tab reaches: the last one stood on, while it is still there.
  const reachable = shown.some((row) => row.key === current) ? current : shown[0]?.key;

  const fold = (row: Row, shut: boolean) => setFolded((before) => {
    const next = new Set(before);
    if (shut) next.add(row.key); else next.delete(row.key);
    return next;
  });
  const go = (row: Row | undefined) => { if (row) elements.current.get(row.key)?.focus(); };
  const activate = (row: Row) => {
    if (row.botId) onOpen(row.botId);
    else if (row.open !== undefined) fold(row, row.open);
  };
  const onKey = (event: KeyboardEvent, row: Row, at: number) => {
    const move: Record<string, () => void> = {
      ArrowDown: () => go(shown[at + 1]),
      ArrowUp: () => go(shown[at - 1]),
      Home: () => go(shown[0]),
      End: () => go(shown.at(-1)),
      ArrowRight: () => { if (row.open === false) fold(row, false); else if (row.open) go(shown[at + 1]); },
      ArrowLeft: () => { if (row.open) fold(row, true); else go(shown.find((one) => one.key === row.parent)); },
      Enter: () => activate(row),
      " ": () => activate(row),
    };
    const act = move[event.key];
    if (!act || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    act();
  };

  return (
    <div role="tree" aria-label={label} className="flex min-w-0 flex-col gap-0.5">
      {shown.map((row, at) => (
        <div key={row.key} role="treeitem" aria-level={row.level} aria-expanded={row.open} tabIndex={row.key === reachable ? 0 : -1}
          ref={(element) => { if (element) elements.current.set(row.key, element); else elements.current.delete(row.key); }}
          onFocus={() => setCurrent(row.key)} onKeyDown={(event) => onKey(event, row, at)} onClick={() => activate(row)}
          style={{ paddingInlineStart: `${(row.level - 1) * 14 + 8}px` }}
          className={cn("flex min-h-11 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg pe-2 text-[13px] hover:bg-raised focus-visible:outline-2 focus-visible:outline-focus sm:min-h-8",
            row.botId ? "text-ink" : "font-medium text-ink-secondary")}>
          {row.botId
            ? <span aria-hidden="true" className="w-3.5 shrink-0" />
            : row.open === undefined
              ? <Network size={14} aria-hidden="true" className="shrink-0" />
              : <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 transition-transform rtl:-scale-x-100", row.open && "rotate-90")} />}
          <span data-tree-name dir="auto" className="min-w-0 truncate">{row.name}</span>
        </div>
      ))}
    </div>
  );
}
