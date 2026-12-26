import { X } from "lucide-react";

import type { CatalogField } from "../../../shared/event-channel";
import { Switch } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { ChannelOwner } from "./ChannelOwner";
import type { StepForm } from "./controls/control";
import { NumberControl } from "./controls/typed";

const PER_DAY: CatalogField = { name: "perDay", control: "number", label: "" };

/** What belongs to the whole channel and to no step. */
export function ChannelOptions({ form, readOnly, onClose }: { form: StepForm; readOnly: boolean; onClose: () => void }) {
  const { flow, log } = form.content, title = t("eventChannels.edit.options"), perDay = t("eventChannels.edit.perDay");
  return (
    <aside aria-label={title} data-channel-options="" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }} className="flex h-full w-[min(380px,100vw)] shrink-0 flex-col border-s border-hairline/40 bg-panel">
      <div className="flex items-center gap-3 border-b border-hairline/40 px-5 py-4"><h2 className="min-w-0 flex-1 text-[15px] font-semibold text-ink">{title}</h2>
        <button type="button" autoFocus onClick={onClose} aria-label={t("automations.panel.close")} className="ui-icon-button ui-button-ghost"><X size={16} aria-hidden="true" /></button></div>
      <fieldset disabled={readOnly} className="m-0 min-w-0 space-y-5 overflow-y-auto border-0 px-5 py-4">
        <ChannelOwner owner={form.content.unit} groups={form.groups} onEdit={form.onEdit} />
        <label className="flex flex-col gap-1.5 text-[13px] font-medium text-ink">{perDay}<NumberControl form={form} field={PER_DAY} path="perDay" label={perDay} value={flow.perDay} onChange={(next) => form.onEdit({ channel: { perDay: typeof next === "number" ? next : null } })} />
          <span className="text-[12px] font-normal text-ink-secondary">{t("eventChannels.edit.perDayHint")}</span></label>
        <div className="flex items-start justify-between gap-3 text-[13px]"><span className="min-w-0"><span className="block font-medium text-ink">{t("eventChannels.edit.log")}</span><span className="mt-0.5 block text-[12px] text-ink-secondary">{t("eventChannels.edit.logHint")}</span></span>
          <Switch checked={log} aria-label={t("eventChannels.edit.log")} onClick={() => form.onEdit({ channel: { log: !log } })} /></div>
      </fieldset>
    </aside>
  );
}
