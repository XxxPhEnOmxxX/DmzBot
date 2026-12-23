import { useContext, useRef, useState } from "react";
import { CircleAlert, Flag } from "lucide-react";

import type { ChannelCatalog, FlowDocument, FlowNode, FlowProblem } from "../../../shared/event-channel";
import { cn } from "@/lib/cn";
import { rowsOf, STEP } from "@/lib/flow-layout";
import { nodeById, stepEntry, targetOf, waysFrom } from "@/lib/flow-links";
import { problemText, stepName, stepSummary, wayText } from "@/lib/flow-words";
import { t } from "@/lib/i18n";
import type { Tile } from "@/lib/node-canvas";
import { AddStep, type StepEdit } from "./AddStep";
import { SlotNames } from "./slot-names";
import { StepIcon } from "./StepIcon";

const DOT = "size-3 rounded-full border-2 border-ink-tertiary bg-app group-hover/way:border-accent group-focus-visible/way:border-accent";

interface FlowStepProps {
  catalog: ChannelCatalog;
  flow: FlowDocument;
  node: FlowNode;
  tile: Tile;
  selected: boolean;
  problem?: FlowProblem;
  /** On the way of a tested event; false when there is one that did not come here. */
  lit?: boolean;
  stopped: boolean;
  /** While a line is being drawn: whether it may end here. */
  target?: boolean;
  hintId: string;
  onOpen: () => void;
  onEdit?: StepEdit;
}

/** One step of a board: its name, what it is set to, and a button for each way out. */
export function FlowStep({ catalog, flow, node, tile, selected, problem, lit, stopped, target, hintId, onOpen, onEdit }: FlowStepProps) {
  const who = useContext(SlotNames), entry = stepEntry(catalog, node), name = stepName(catalog, flow, node, who), options = stepSummary(catalog, node, who), rows = rowsOf(catalog, node);
  const single = waysFrom(catalog, node).find((from) => from === node.id);
  const note = problem ? problemText(problem) : stopped ? t("eventChannels.board.stopped") : null, Mark = problem ? CircleAlert : Flag;
  return (
    <div role="group" aria-label={name} data-flow-step={node.id} data-lit={lit ? "" : undefined} style={{ left: tile.x, top: tile.y, width: tile.width, height: tile.height }}
      className={cn("absolute rounded-xl border bg-card text-ink transition-opacity duration-[120ms] motion-reduce:transition-none",
        problem || stopped ? "border-warning" : selected || lit || target ? "border-accent" : "border-hairline",
        (selected || target) && "ring-1 ring-accent", (lit === false || target === false) && "opacity-45")}>
      {!entry?.start && <span aria-hidden="true" className="absolute -start-1.5 size-3 rounded-full border-2 border-ink-tertiary bg-app" style={{ top: STEP.head / 2 - 6 }} />}
      <button type="button" data-flow-open={node.id} aria-pressed={selected} aria-describedby={hintId} onClick={onOpen} title={name} style={{ height: tile.height - rows.length * STEP.way }}
        className={cn("flex w-full cursor-pointer flex-col items-stretch justify-start px-3 text-start outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus", rows.length ? "rounded-t-xl" : "rounded-xl")}>
        <span className="flex items-center gap-2 pe-3" style={{ height: STEP.head }}>
          <span className="shrink-0 text-ink-secondary"><StepIcon icon={entry?.icon} /></span>
          <span dir="auto" className="min-w-0 truncate text-[13px] font-medium leading-[18px]">{name}</span>
        </span>
        {options.map(({ label, value }) => (
          <span key={label} className="block" style={{ height: STEP.option }}>
            <span className="block truncate text-[12px] leading-4 text-ink-tertiary">{label}</span>
            <span dir="auto" className="block truncate text-[13px] leading-[18px]" title={value}>{value}</span>
          </span>
        ))}
        {note && <span className="sr-only">{note}</span>}
      </button>
      {single && <Way {...{ catalog, flow, node, onEdit }} from={single} />}
      {rows.map((from) => <Way key={from} {...{ catalog, flow, node, onEdit }} from={from} row />)}
      {note && <p aria-hidden="true" title={note} className="absolute start-0 top-full mt-1.5 flex w-[calc(100%+64px)] items-center gap-1.5 text-[12px] leading-4 text-ink"><Mark size={14} className="shrink-0 text-warning" /><span className="truncate">{note}</span></p>}
    </div>
  );
}

function Way({ catalog, flow, node, from, row, onEdit }: Pick<FlowStepProps, "catalog" | "flow" | "node" | "onEdit"> & { from: string; row?: true }) {
  const who = useContext(SlotNames), [open, setOpen] = useState(false), anchor = useRef<HTMLButtonElement>(null);
  const way = row ? wayText(catalog, node, from.slice(node.id.length + 1)) : t("eventChannels.board.next"), next = nodeById(flow, targetOf(flow, from) ?? "");
  const label = next ? t("eventChannels.board.way", { way, step: stepName(catalog, flow, next, who) }) : t("eventChannels.board.wayNone", { way });
  const shape = row ? "relative flex w-full items-center border-t border-hairline ps-3 pe-4 text-start text-[13px] leading-[18px] last-of-type:rounded-b-xl" : "absolute -end-4 flex w-8 items-center justify-center rounded-full";
  const style = row ? { height: STEP.way } : { top: STEP.head / 2 - 16, height: 32 };
  const inside = <>
    {row && <span dir="auto" className="min-w-0 truncate" title={way}>{way}</span>}
    <span aria-hidden="true" className={cn(DOT, row && "absolute -end-1.5")} />
  </>;
  if (!onEdit) return <div role="note" aria-label={label} data-flow-way={from} style={style} className={shape}>{inside}</div>;
  return <>
    <button ref={anchor} type="button" data-flow-way={from} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} style={style}
      className={cn("group/way cursor-pointer focus-visible:outline-2 focus-visible:outline-focus", row && "hover:bg-ink/[0.06]", shape)}>{inside}</button>
    {open && <AddStep {...{ catalog, flow, from, anchor }} label={t("eventChannels.board.menu", { way })} onEdit={onEdit} onClose={() => setOpen(false)} />}
  </>;
}
