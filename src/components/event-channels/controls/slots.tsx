import { Plus, X } from "lucide-react";

import type { ChannelEdit, SlotFilling } from "../../../../shared/event-channel-edits";
import { freeName, isRecord, listedValues, optionAt, type Options } from "@/lib/flow-options";
import { Select } from "@/components/Select";
import { t } from "@/lib/i18n";
import type { ControlProps, StepForm } from "./control";
import { Pick } from "./picks";
import { CHANNEL_INPUT } from "../field";

const NEW = { one: "bot:", team: "team:", group: "group:" };
/** Every slot the channel fills, or a step names in whatever option. */
const taken = ({ content: { flow, slots } }: StepForm): string[] => [...Object.keys(slots), ...JSON.stringify(flow.nodes).matchAll(/"(?:slot|as)":"([^"]+)"/g)].map((one) => (typeof one === "string" ? one : one[1]!));

/** Who fills a slot: one bot, a department, a group, or several bots. With `single`, only the first is offered; the others show where they already are. */
function Filling({ form, slot, label, single = false, onFill }: { form: StepForm; slot: string; label: string; single?: boolean; onFill: (to: SlotFilling | null) => void }) {
  const now = form.content.slots[slot], bots = now && "bots" in now ? now.bots : [], several = bots.length > 1;
  const free = form.bots.filter(({ personal }) => !personal);
  const nameOf = (id: string) => form.bots.find((bot) => bot.id === id)?.name ?? t("eventChannels.edit.otherBot");
  const teams = single ? [] : form.teams.toSorted((a, b) => a.name.localeCompare(b.name));
  const groups = single ? [] : form.groups.toSorted((a, b) => a.name.localeCompare(b.name));
  const department = (key: string) => ({ value: NEW.team + key, label: t("eventChannels.edit.department", { name: form.teams.find((one) => one.key === key)?.name ?? key }) });
  const group = (id: string) => ({ value: NEW.group + id, label: t("eventChannels.edit.group", { name: form.groups.find((one) => one.id === id)?.name ?? id }) });
  const chosen = !now ? null : "team" in now ? department(now.team) : "unit" in now ? group(now.unit) : bots[0] ? { value: NEW.one + bots[0], label: nameOf(bots[0]) } : null;
  const value = chosen?.value ?? "";
  const pick = (next: string | undefined) => onFill(!next ? null : next.startsWith(NEW.team) ? { team: next.slice(NEW.team.length) } : next.startsWith(NEW.group) ? { unit: next.slice(NEW.group.length) } : { bots: [next.slice(NEW.one.length)] });
  const options = [...free.map(({ id, name }) => ({ value: NEW.one + id, label: name })), ...teams.map(({ key }) => department(key)), ...groups.map(({ id }) => group(id))];
  if (chosen && !options.some((one) => one.value === value)) options.push(chosen);
  const rest = free.filter(({ id }) => !bots.includes(id));
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      {!options.length && <p className="text-[13px] text-ink-secondary">{t("eventChannels.edit.noBots")}</p>}
      {!several && <Pick value={value} label={label} options={options} onChange={pick} />}
      {several && <ul aria-label={label} className="flex flex-wrap gap-1.5">{bots.map((id) => (
        <li key={id} className="flex items-center gap-1 rounded-full bg-inset ps-2.5 text-[13px] text-ink"><span className="min-w-0 truncate">{nameOf(id)}</span>
          <button type="button" aria-label={t("eventChannels.edit.takeOut", { name: nameOf(id) })} onClick={() => onFill({ bots: bots.filter((one) => one !== id) })} className="ui-icon-button ui-button-ghost size-6"><X size={12} aria-hidden="true" /></button></li>
      ))}</ul>}
      {!single && bots.length > 0 && rest.length > 0 && (
        <Select size="sm" className="w-full" value="" aria-label={t("eventChannels.edit.anotherBot")} onChange={(event) => onFill({ bots: [...bots, event.target.value] })}>
          <option value="">{t("eventChannels.edit.anotherBot")}</option>
          {rest.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </Select>
      )}
    </div>
  );
}

/** The one bot whose access a step uses. */
export function SlotControl({ form, label, value, onChange }: ControlProps) {
  const slot = typeof value === "string" ? value : "";
  return <Filling single form={form} slot={slot} label={label} onFill={(to) => {
    if (slot) { form.onEdit({ slot, to }); return; }
    const name = freeName(taken(form), "bot");
    onChange(name, { slot: name, to });
  }} />;
}

/** Whom the step wakes: one, or one for each value of the field that picks. */
export function DestinationsControl({ form, label, value, onChange }: ControlProps) {
  const by = optionAt(form.node, "by"), given = Array.isArray(value) ? value.filter(isRecord) : [], rows: Options[] = given.length ? given : [{}];
  const known = typeof by === "string" ? listedValues(form.content.flow, by) : [], many = typeof by === "string" || rows.length > 1;
  const put = (at: number, change: Options, ...more: ChannelEdit[]) => onChange(rows.map((row, index) => (index === at ? { ...row, ...change } : row)), ...more);
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label={label} className="flex flex-col gap-3">{rows.map((row, at) => {
        const slot = typeof row.slot === "string" ? row.slot : "", shown = row.value === undefined ? "" : String(row.value), who = t("eventChannels.edit.who", { value: shown || at + 1 });
        return (
          <li key={at} data-destination={at} className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              {many && (known.length ? <Pick value={shown} label={t("eventChannels.edit.whenValue")} options={known.map((one) => ({ value: one, label: one }))} onChange={(next) => put(at, { value: next })} />
                : <input type="text" dir="auto" value={shown} aria-label={t("eventChannels.edit.whenValue")} placeholder={t("eventChannels.edit.whenValue")} autoComplete="off" onChange={(event) => put(at, { value: event.target.value || undefined })} className={CHANNEL_INPUT} />)}
              <Filling form={form} slot={slot} label={who} onFill={(to) => {
                if (slot) { form.onEdit({ slot, to }); return; }
                const name = freeName(taken(form), "bot");
                put(at, { slot: name }, { slot: name, to });
              }} />
            </div>
            {rows.length > 1 && <button type="button" aria-label={t("eventChannels.edit.takeOut", { name: shown || String(at + 1) })} onClick={() => onChange(rows.filter((_row, index) => index !== at))} className="ui-icon-button ui-button-ghost"><X size={14} aria-hidden="true" /></button>}
          </li>
        );
      })}</ul>
      {many && <button type="button" onClick={() => onChange([...rows, {}])} className="ui-button ui-button-sm self-start"><Plus size={14} aria-hidden="true" />{t("eventChannels.edit.addDestination")}</button>}
    </div>
  );
}
