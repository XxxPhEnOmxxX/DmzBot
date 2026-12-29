import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowLeftRight, ArrowUp, FolderInput, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Arrange, Drop, Move } from "@/lib/studio/drag";
import { navigateThreadMenu } from "../BotProjects";
import { MENU_ITEM_SEPARATOR, MENU_SHEET } from "../menu-recipe";
import type { NodeAction } from "./UnitMenu";
import { reasonText } from "./use-studio-changes";

const EDGE = 8;

function Item({ icon: Icon, off = false, inset = 0, onClick, children }: { icon?: LucideIcon; off?: boolean; inset?: number; onClick: () => void; children: ReactNode }) {
  // Not `disabled`: the keyboard has to reach it for its reason to be read.
  return <button type="button" role="menuitem" tabIndex={-1} aria-disabled={off || undefined} onClick={() => { if (!off) onClick(); }} style={inset ? { paddingInlineStart: 8 + inset } : undefined}
    className={cn("flex min-h-[30px] w-full shrink-0 items-center gap-2 rounded-md px-2 py-1.5 text-start text-[14px] leading-[18px] text-ink hover:bg-menu-hover focus-visible:bg-menu-hover touch:min-h-10", off && "cursor-default text-ink-tertiary")}>
    {Icon && <Icon size={16} aria-hidden className="shrink-0" />}<span className="min-w-0 flex-1">{children}</span>
  </button>;
}

/** What can be done to a node; and what the drag does, without it: up, down, across the company, and into another unit. */
export function NodeMenu({ at, name, listTitle = t("studio.moveTo"), up, down, across, destinations, actions = [], onDrop, onClose }: {
  /** Where on the page it opens. */
  at: { left: number; top: number };
  name: string;
  /** What choosing a destination does. */
  listTitle?: string;
  /** Null is the end of the row; left out, this person does not arrange it. */
  up?: Arrange | null;
  down?: Arrange | null;
  across: Arrange | null;
  destinations: readonly { name: string; level: number; drop: Move }[];
  /** What it has besides, first. */
  actions?: readonly NodeAction[];
  onDrop: (drop: Drop) => void;
  onClose: () => void;
}) {
  const [listing, setListing] = useState(false), sheet = useRef<HTMLDivElement>(null), [place, setPlace] = useState(at);
  // Taken before the sheet takes the focus.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const own = sheet.current!, { width, height } = own.getBoundingClientRect();
    setPlace({ left: Math.max(EDGE, Math.min(at.left, innerWidth - width - EDGE)), top: Math.max(EDGE, Math.min(at.top, innerHeight - height - EDGE)) });
    own.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
  }, [at.left, at.top, listing]);
  useEffect(() => {
    const own = sheet.current!;
    const outside = (event: Event) => { if (!(event.target instanceof Node && own.contains(event.target))) close.current(); };
    document.addEventListener("pointerdown", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      if (opener?.isConnected && (document.activeElement === document.body || own.contains(document.activeElement))) opener.focus({ preventScroll: true });
    };
  }, [opener]);
  const choose = (drop: Drop) => { onClose(); onDrop(drop); };
  return createPortal(<div ref={sheet} role="menu" aria-label={listing ? listTitle : t("studio.actionsOf", { name })} style={place}
    className={cn("fixed z-50 max-h-[min(420px,calc(100dvh-16px))] w-[260px] overflow-y-auto", MENU_SHEET)}
    onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === "Escape") { event.preventDefault(); if (listing) setListing(false); else onClose(); }
      else if (event.key === "Tab") { event.preventDefault(); onClose(); }
      else navigateThreadMenu(event);
    }}>
    {listing ? destinations.map(({ name: unit, level, drop }) => <Item key={drop.unit ?? ""} off={!drop.allowed} inset={(level - 1) * 12} onClick={() => choose(drop)}>
      <bdi className="block truncate" title={unit}>{unit}</bdi>
      {!drop.allowed && <span className="block text-[12px] leading-4">{reasonText(drop.reason)}</span>}
    </Item>) : <>
      {actions.map(({ icon, label, onClick }) => <Item key={label} icon={icon} onClick={() => { onClose(); onClick(opener ?? document.body); }}>{label}</Item>)}
      {actions.length > 0 && (destinations.length > 0 || up !== undefined || down !== undefined || across) && <div role="separator" className={MENU_ITEM_SEPARATOR} />}
      {destinations.length > 0 && <Item icon={FolderInput} onClick={() => setListing(true)}>{listTitle}</Item>}
      {up !== undefined && <Item icon={ArrowUp} off={!up} onClick={() => choose(up!)}>{t("studio.moveUp")}</Item>}
      {down !== undefined && <Item icon={ArrowDown} off={!down} onClick={() => choose(down!)}>{t("studio.moveDown")}</Item>}
      {across && <Item icon={ArrowLeftRight} onClick={() => choose(across)}>{t("studio.moveAcross")}</Item>}
    </>}
  </div>, document.body);
}
