import { useContext, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

import type { ChannelCatalog, FlowNode } from "../../../shared/event-channel";
import type { ChannelContent, ChannelEdit } from "../../../shared/event-channel-edits";
import { nodeById, targetOf, waysFrom } from "@/lib/flow-links";
import { stepName, wayText } from "@/lib/flow-words";
import { t } from "@/lib/i18n";
import { AddStep, type StepEdit } from "./AddStep";
import { SlotNames } from "./slot-names";

interface NextStepsProps {
  catalog: ChannelCatalog;
  content: ChannelContent;
  node: FlowNode;
  /** None for a person who may only look. */
  onEdit?: (...edits: ChannelEdit[]) => void;
  /** A step was added from here. */
  onOpen?: (step: string) => void;
}

/** "After this step": where each way out leads, in words, and the same menu the board has. Nothing where the flow ends. */
export function NextSteps({ catalog, content: { flow }, node, onEdit, onOpen }: NextStepsProps) {
  const ways = waysFrom(catalog, node), [said, setSaid] = useState("");
  const edit: StepEdit | undefined = onEdit && ((edits, what, added) => { onEdit(...edits); setSaid(what); if (added !== undefined) onOpen?.(added); });
  if (!ways.length) return null;
  return (
    <section aria-label={t("eventChannels.board.after")} data-next-steps={node.id}>
      <h3 className="mb-2 text-[13px] text-ink-secondary">{t("eventChannels.board.after")}</h3>
      <ul className="space-y-2">{ways.map((from) => <Next key={from} {...{ catalog, flow, node, from }} onEdit={edit} />)}</ul>
      <p role="status" className="sr-only">{said}</p>
    </section>
  );
}

function Next({ catalog, flow, node, from, onEdit }: Pick<NextStepsProps, "catalog" | "node"> & { flow: ChannelContent["flow"]; from: string; onEdit?: StepEdit }) {
  const who = useContext(SlotNames), [open, setOpen] = useState(false), anchor = useRef<HTMLButtonElement>(null), next = nodeById(flow, targetOf(flow, from) ?? "");
  const way = from === node.id ? t("eventChannels.board.next") : wayText(catalog, node, from.slice(node.id.length + 1)), leads = next ? stepName(catalog, flow, next, who) : t("eventChannels.board.nothing");
  return (
    <li className="flex items-center justify-between gap-3 text-[13px]">
      <span dir="auto" className="min-w-0 break-words text-ink">{way}</span>
      {onEdit ? <button ref={anchor} type="button" data-next-step={from} aria-haspopup="menu" aria-expanded={open} aria-label={`${way}: ${leads}`} onClick={() => setOpen(!open)} className="ui-button ui-button-sm max-w-[55%] shrink-0">
        <span className="min-w-0 truncate">{leads}</span><ChevronDown size={12} aria-hidden="true" />
      </button> : <span className="max-w-[55%] shrink-0 truncate text-ink-secondary">{leads}</span>}
      {open && onEdit && <AddStep {...{ catalog, flow, from, anchor, onEdit }} label={t("eventChannels.board.menu", { way })} onClose={() => setOpen(false)} />}
    </li>
  );
}
