import { useId, useRef, useState } from "react";
import { Plus } from "lucide-react";

import type { ChannelEdit } from "../../../../shared/event-channel-edits";
import { BY_BOT, givenFields, hasTypeField, isRecord, optionAt, type Options, typesGone, withGiven, withoutGiven, withoutType, withType, withTypeField } from "@/lib/flow-options";
import { t, tFromServer } from "@/lib/i18n";
import type { ControlProps } from "./control";
import { Checks, EntryControl, pickedEntry } from "./picks";
import { OptionForm } from "../OptionForm";
import { CHANNEL_INPUT } from "../field";

const NAME = /^[a-z][a-z0-9_-]{0,39}$/;

/** Events from inside: each has a name, where it comes from and that origin's options. The fields a bot gives with one are
 * places of the source's own fields, so they change together and are undone together. */
export function NamedEntriesControl({ form, field, path, value, onChange }: ControlProps) {
  const events = isRecord(value) ? value : {}, fields = isRecord(form.node.fields) ? form.node.fields : {}, origins = form.catalog.lists[field.list!];
  const [adding, setAdding] = useState(""), [open, setOpen] = useState<string | null>(null), wrongId = useId(), aboutId = useId(), input = useRef<HTMLInputElement>(null);
  const types = optionAt(form.node, "event.types"), outside = Array.isArray(types) ? types.map(String) : [];
  const name = adding.trim(), taken = Object.hasOwn(events, name) || outside.includes(name), wrong = name !== "" && (taken || !NAME.test(name)), gone = typesGone(form.content.flow, fields);
  const alongside = (next: Options): ChannelEdit[] => (JSON.stringify(next) === JSON.stringify(fields) ? [] : [{ set: form.node.id, options: { fields: next } }]);
  const setFields = (next: Options) => form.onEdit(...alongside(next));
  const put = (type: string, options: Options, ...more: ChannelEdit[]) => onChange({ ...events, [type]: Object.fromEntries(Object.entries(options).filter(([, now]) => now !== null && now !== undefined)) }, ...more);
  const add = () => { if (!name || wrong) return; put(name, { kind: origins[0]!.name }, ...alongside(withType(fields, name))); setAdding(""); setOpen(name); };
  const remove = (type: string) => {
    const left = Object.fromEntries(Object.entries(events).filter(([one]) => one !== type));
    onChange(Object.keys(left).length ? left : undefined, ...alongside(withoutType(form.content.flow, fields, type)));
    input.current?.focus();
  };
  return <div className="flex flex-col gap-2">
    {Object.keys(events).length > 0 && <ul className="flex flex-col divide-y divide-hairline/40">{Object.entries(events).map(([type, raw]) => {
      const now = isRecord(raw) ? raw : {}, origin = origins.find((entry) => entry.name === pickedEntry(now)), given = givenFields(fields, type);
      const wrongHere = form.problems.some(({ option = "", name: what }) => option === `${path}.${type}` || option.startsWith(`${path}.${type}.`) || (option === path && what === type));
      return <li key={type} data-entry={type} className="py-1.5">
        <button type="button" aria-expanded={open === type} onClick={() => setOpen(open === type ? null : type)} className="flex w-full items-baseline justify-between gap-3 py-1 text-start text-[13px]">
          <span className="min-w-0 break-words font-medium text-ink">{type}</span><span className={wrongHere ? "text-danger" : "text-ink-secondary"}>{wrongHere ? t("eventChannels.edit.check") : tFromServer(origin?.label, pickedEntry(now))}</span>
        </button>
        {open === type && <div className="flex flex-col gap-3 pb-2 pt-1">
          <label className="flex flex-col gap-1.5 text-[13px] text-ink">{t("eventChannels.edit.inside.from")}
            <EntryControl form={form} field={{ ...field, control: "entry", optional: undefined }} path={`${path}.${type}`} label={t("eventChannels.edit.inside.from")} value={now} onChange={(next) => put(type, isRecord(next) ? next : {}, ...(pickedEntry(next) === BY_BOT ? [] : alongside(withoutGiven(form.content.flow, fields, type))))} /></label>
          {origin && origin.form.length > 0 && <OptionForm key={origin.name} form={form} fields={origin.form} path={`${path}.${type}.`} options={now} onPatch={(patch, ...more) => put(type, { ...now, ...patch }, ...more)} />}
          {origin?.name === BY_BOT && <div role="group" aria-label={t("eventChannels.edit.inside.fields")} className="flex flex-col gap-1.5 text-[13px] text-ink">{t("eventChannels.edit.inside.fields")}
            <Checks picked={given.filter((one) => one.given).map((one) => one.name)} options={given.map((one) => ({ value: one.name, label: one.name }))} onChange={(next = []) => setFields(withGiven(fields, type, next))} empty={t("eventChannels.edit.noFields")} /></div>}
          <button type="button" onClick={() => remove(type)} className="ui-button ui-button-sm ui-button-ghost -ms-2.5 self-start text-danger">{t("eventChannels.edit.inside.remove")}</button>
        </div>}
      </li>;
    })}</ul>}
    <div className="flex gap-2">
      <input ref={input} type="text" value={adding} aria-label={t("eventChannels.edit.inside.name")} placeholder={t("eventChannels.edit.inside.name")} spellCheck={false} autoComplete="off" autoCapitalize="off" aria-invalid={wrong || undefined} aria-describedby={wrong ? wrongId : undefined}
        onChange={(event) => setAdding(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); add(); } }} className={CHANNEL_INPUT} />
      <button type="button" disabled={!name || wrong} onClick={add} className="ui-button ui-button-sm shrink-0"><Plus size={14} aria-hidden="true" />{t("eventChannels.edit.inside.add")}</button>
    </div>
    {wrong && <p id={wrongId} role="alert" className="text-[12px] text-danger">{t(taken ? "eventChannels.edit.inside.taken" : "eventChannels.edit.inside.wrong")}</p>}
    {Object.keys(events).length > 0 && !hasTypeField(fields) && <div className="flex flex-col items-start gap-1.5">
      <p id={aboutId} className="text-[12px] text-ink-secondary">{t("eventChannels.edit.inside.typeAbout")}</p>
      <button type="button" aria-describedby={aboutId} onClick={() => { setFields(withTypeField(fields, outside, Object.keys(events))); input.current?.focus(); }} className="ui-button ui-button-sm">{t("eventChannels.edit.inside.typeField")}</button>
    </div>}
    {gone.length > 0 && <p role="status" className="text-[12px] text-warning">{t("eventChannels.edit.inside.typeGone", { name: gone.join(", ") })}</p>}
  </div>;
}
