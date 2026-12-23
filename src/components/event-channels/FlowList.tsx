import { useContext, useRef, useState } from "react";
import { CircleAlert, Plus } from "lucide-react";

import type { ChannelCatalog, FlowProblem } from "../../../shared/event-channel";
import type { ChannelContent, ChannelEdit } from "../../../shared/event-channel-edits";
import { cn } from "@/lib/cn";
import { layoutFlow } from "@/lib/flow-layout";
import { nodeById, stepEntry } from "@/lib/flow-links";
import { problemText, stepName, stepSummary } from "@/lib/flow-words";
import { t } from "@/lib/i18n";
import { AddStep } from "./AddStep";
import { NextSteps } from "./NextSteps";
import { SlotNames } from "./slot-names";
import { StepIcon } from "./StepIcon";

interface FlowListProps {
  catalog: ChannelCatalog;
  content: ChannelContent;
  problems?: readonly FlowProblem[];
  selected: string | null;
  onSelect: (step: string) => void;
  /** None for a person who may only look. */
  onEdit?: (...edits: ChannelEdit[]) => void;
}

/** The same flow as the board, one step under the other in the order an event goes through them. */
export function FlowList({ catalog, content, problems = [], selected, onSelect, onEdit }: FlowListProps) {
  const { flow } = content, who = useContext(SlotNames), [first, setFirst] = useState(false), anchor = useRef<HTMLButtonElement>(null);
  return (
    <div data-flow-list="" className="h-full min-h-0 overflow-y-auto">
      <ol aria-label={t("eventChannels.board.label")} className="mx-auto flex w-full max-w-2xl flex-col gap-3 p-4 sm:p-6">
        {layoutFlow(catalog, flow).tiles.map(({ key }) => {
          const node = nodeById(flow, key)!, options = stepSummary(catalog, node, who), wrong = problems.find((one) => one.node === key);
          return (
            <li key={key} data-flow-step={key} className={cn("rounded-2xl border bg-card", wrong ? "border-warning" : selected === key ? "border-accent" : "border-hairline/40")}>
              <button type="button" data-flow-open={key} aria-pressed={selected === key} onClick={() => onSelect(key)} className="flex w-full cursor-pointer items-start gap-3 rounded-t-2xl px-4 py-3 text-start focus-visible:outline-2 focus-visible:outline-focus">
                <span className="mt-0.5 shrink-0 text-ink-secondary"><StepIcon icon={stepEntry(catalog, node)?.icon} /></span>
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block break-words text-[15px] font-medium leading-snug text-ink">{stepName(catalog, flow, node, who)}</span>
                  {options.map(({ label, value }) => <span key={label} className="mt-0.5 block break-words text-[13px] text-ink-secondary">{label}: <span dir="auto" className="text-ink">{value}</span></span>)}
                  {wrong && <span className="mt-1 flex items-center gap-1.5 text-[13px] text-ink"><CircleAlert size={14} aria-hidden="true" className="shrink-0 text-warning" />{problemText(wrong)}</span>}
                </span>
              </button>
              <div className="border-t border-hairline/30 px-4 py-3 empty:hidden"><NextSteps catalog={catalog} content={content} node={node} onEdit={onEdit} onOpen={onSelect} /></div>
            </li>
          );
        })}
        {!flow.nodes.length && onEdit && <li className="flex justify-center py-12">
          <button ref={anchor} type="button" data-flow-first="" aria-haspopup="menu" aria-expanded={first} onClick={() => setFirst(!first)} className="ui-button ui-button-md"><Plus size={16} aria-hidden="true" />{t("eventChannels.board.first")}</button>
          {first && <AddStep {...{ catalog, flow, anchor }} from={null} label={t("eventChannels.board.first")} onClose={() => setFirst(false)} onEdit={(edits, _said, added) => { onEdit(...edits); if (added !== undefined) onSelect(added); }} />}
        </li>}
      </ol>
    </div>
  );
}
