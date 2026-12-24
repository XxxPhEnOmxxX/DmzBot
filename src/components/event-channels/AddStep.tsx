import { useContext, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Unlink } from "lucide-react";

import type { ChannelCatalog, FlowDocument } from "../../../shared/event-channel";
import type { ChannelEdit } from "../../../shared/event-channel-edits";
import { anchoredMenuPosition, nextMenuIndex } from "@/components/SidebarPopoverMenu";
import { MENU_GUTTER, MENU_ICON, MENU_LABEL, MENU_NOTE, MENU_ROW, MENU_SEPARATOR, MENU_SHEET } from "@/components/menu-recipe";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { cn } from "@/lib/cn";
import { addStep, linkRefusal, nextTypes, nodeById, stepEntry, targetOf } from "@/lib/flow-links";
import { stepName, typeName } from "@/lib/flow-words";
import { t } from "@/lib/i18n";
import { SlotNames } from "./slot-names";
import { StepIcon } from "./StepIcon";

/** `added` is the step a gesture made, to open it. */
export type StepEdit = (edits: ChannelEdit[], said: string, added?: string) => void;

interface AddStepProps {
  catalog: ChannelCatalog;
  flow: FlowDocument;
  /** The way out it follows; null for a flow's first step. */
  from: string | null;
  anchor: RefObject<HTMLElement | null>;
  label: string;
  onEdit: StepEdit;
  onClose: () => void;
}

/** The menu of a way out: a new step, one already there, or nothing. It offers only what may come there. */
export function AddStep({ catalog, flow, from, anchor, label, onEdit, onClose }: AddStepProps) {
  const who = useContext(SlotNames), sheet = useRef<HTMLDivElement>(null), [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const types = nextTypes(catalog, flow, from), now = from === null ? undefined : targetOf(flow, from), linked = now === undefined ? undefined : nodeById(flow, now);
  const there = from === null ? [] : flow.nodes.filter(({ id }) => id !== now && linkRefusal(catalog, flow, from, id) === null);

  const close = (refocus = true) => { onClose(); if (refocus) anchor.current?.focus({ preventScroll: true }); };
  usePopoverDismiss(true, sheet, () => close(sheet.current?.contains(document.activeElement)));
  useLayoutEffect(() => {
    if (!anchor.current || !sheet.current) return;
    setPlace(anchoredMenuPosition(anchor.current.getBoundingClientRect(), { width: sheet.current.offsetWidth, height: sheet.current.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, false, "end"));
    rows()[0]?.focus({ preventScroll: true });
  }, []);
  const rows = () => [...sheet.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []];
  const onKeyDown = (event: KeyboardEvent) => {
    // The board under the menu has keys of its own, and hears a portal's.
    event.stopPropagation();
    const list = rows(), next = nextMenuIndex(event.key, list.indexOf(document.activeElement as HTMLElement), list.length);
    if (next !== null) { event.preventDefault(); list[next]?.focus(); }
    else if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); event.nativeEvent.stopImmediatePropagation(); close(); }
  };
  const pick = (edits: ChannelEdit[], said: string, added?: string) => { close(); onEdit(edits, said, added); };
  const row = (key: string, icon: ReactNode, name: string, onClick: () => void) => (
    <button key={key} type="button" role="menuitem" tabIndex={-1} onClick={onClick} className={MENU_ROW} title={name}>
      <span className={cn(MENU_GUTTER, MENU_ICON)}>{icon}</span><span className="min-w-0 truncate">{name}</span>
    </button>
  );

  return createPortal(
    <div ref={sheet} role="menu" aria-label={label} data-flow-menu="" onKeyDown={onKeyDown} onPointerDown={(event) => event.stopPropagation()}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, opacity: place ? undefined : 0 }}
      className={cn(MENU_SHEET, "fixed z-[60] max-h-[calc(100vh-16px)] w-64 gap-0 overflow-y-auto")}>
      {types.length > 0 && <div className={MENU_LABEL} role="presentation">{t("eventChannels.board.newStep")}</div>}
      {types.map(({ name, icon }) => row(`new ${name}`, <StepIcon icon={icon} />, typeName(catalog, name), () => {
        const edits = addStep(catalog, flow, from, name), id = (edits[0] as { add: { id: string } }).add.id;
        pick(edits, t("eventChannels.board.added", { step: typeName(catalog, name) }), id);
      }))}
      {there.length > 0 && <div className={cn(MENU_LABEL, "mt-1")} role="presentation">{t("eventChannels.board.thereStep")}</div>}
      {there.map((node) => row(`to ${node.id}`, <StepIcon icon={stepEntry(catalog, node)?.icon} />, stepName(catalog, flow, node, who), () =>
        pick([{ link: [from!, node.id] }], t("eventChannels.board.linked", { step: stepName(catalog, flow, node, who) }))))}
      {!types.length && !there.length && !linked && <p className={MENU_NOTE}>{t("eventChannels.board.noChoice")}</p>}
      {linked && <>
        {(types.length > 0 || there.length > 0) && <div role="separator" className={MENU_SEPARATOR} />}
        {row("unlink", <Unlink size={16} aria-hidden="true" />, t("eventChannels.board.unlink"), () => pick([{ unlink: [from!, linked.id] }], t("eventChannels.board.unlinked", { step: stepName(catalog, flow, linked, who) })))}
      </>}
    </div>, document.body);
}
