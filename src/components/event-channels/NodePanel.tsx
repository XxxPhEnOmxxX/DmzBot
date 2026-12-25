import { useContext, useEffect, useRef } from "react";
import { Trash2, X } from "lucide-react";

import type { ChannelCatalog, FlowNode } from "../../../shared/event-channel";
import type { ChannelEdit } from "../../../shared/event-channel-edits";
import { stepEntry } from "@/lib/flow-links";
import { problemText, stepName, typeName } from "@/lib/flow-words";
import { t, tFromServer } from "@/lib/i18n";
import type { StepForm } from "./controls/control";
import { TextControl } from "./controls/typed";
import { NextSteps } from "./NextSteps";
import { OptionForm } from "./OptionForm";
import { SlotNames } from "./slot-names";

export interface NodePanelProps extends Omit<StepForm, "onEdit"> {
  catalog: ChannelCatalog;
  node: FlowNode;
  /** None for a person who may only look. */
  onEdit?: (...edits: ChannelEdit[]) => void;
  onOpen: (step: string) => void;
  onClose: () => void;
}

const nothing = () => {};

/** One step of the flow: its name, its options as the catalog lists them, where it leads, and taking it away. */
export function NodePanel({ catalog, content, bots, teams, groups, problems, node, onEdit, onOpen, onClose }: NodePanelProps) {
  const panel = useRef<HTMLElement>(null), entry = stepEntry(catalog, node), type = typeName(catalog, node.type), name = stepName(catalog, content.flow, node, useContext(SlotNames)), help = tFromServer(entry?.help, "");
  const here = problems.filter((problem) => problem.node === node.id), whole = [...new Set(here.filter(({ option }) => !option).map(problemText))];
  const form: StepForm = { catalog, content, node, bots, teams, groups, problems: here, onEdit: onEdit ?? nothing };
  const set = (options: Record<string, unknown>, ...more: ChannelEdit[]) => form.onEdit({ set: node.id, options }, ...more);
  // Opened with the keyboard, the keyboard goes to it; with the mouse, the board keeps its own keys.
  useEffect(() => { if (document.activeElement?.matches(":focus-visible")) panel.current?.focus({ preventScroll: true }); }, [node.id]);
  return (
    <aside ref={panel} tabIndex={-1} data-step-panel={node.id} aria-label={name} onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); onClose(); } }}
      className="flex h-full w-[min(380px,100vw)] shrink-0 flex-col border-s border-hairline/40 bg-panel outline-none">
      <div className="flex items-start gap-3 border-b border-hairline/40 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 dir="auto" className="break-words text-[15px] font-semibold leading-snug text-ink">{name}</h2>
          {help && <p className="mt-0.5 text-[13px] text-ink-secondary">{help}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label={t("automations.panel.close")} className="ui-icon-button ui-button-ghost"><X size={16} aria-hidden="true" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {whole.length > 0 && <ul className="mb-4 space-y-1 text-[13px] text-danger">{whole.map((text) => <li key={text}>{text}</li>)}</ul>}
        <fieldset key={node.id} disabled={!onEdit} className="m-0 min-w-0 space-y-5 border-0 p-0">
          <label className="flex flex-col gap-1.5"><span className="text-[13px] font-medium leading-[18px] text-ink">{t("eventChannels.edit.stepName")}</span>
            <TextControl form={form} field={{ name: "name", control: "text", label: "" }} path="name" label={t("eventChannels.edit.stepName")} value={node.name} onChange={(next) => set({ name: typeof next === "string" ? next.slice(0, 60) : null })} />
            <span className="text-[12px] text-ink-secondary">{t("eventChannels.edit.stepNameHint", { type })}</span></label>
          {entry ? <OptionForm form={form} fields={entry.form} options={node} onPatch={set} /> : <p className="text-[13px] text-ink-secondary">{t("eventChannels.edit.unknownType", { type: node.type })}</p>}
        </fieldset>
        <div className="mt-6"><NextSteps catalog={catalog} content={content} node={node} onEdit={onEdit} onOpen={onOpen} /></div>
      </div>
      {onEdit && <div className="flex shrink-0 border-t border-hairline/40 px-5 py-3.5">
        <button type="button" onClick={() => { onEdit({ remove: node.id }); onClose(); }} className="ui-button ui-button-md ui-button-ghost -ms-3 text-danger"><Trash2 size={14} aria-hidden="true" />{t("eventChannels.edit.removeStep")}</button>
      </div>}
    </aside>
  );
}
