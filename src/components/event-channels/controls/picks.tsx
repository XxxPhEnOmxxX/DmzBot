import type { CatalogEntry } from "../../../../shared/event-channel";
import { Select } from "@/components/Select";
import { Switch } from "@/components/SettingsPrimitives";
import { isRecord, sourceFields } from "@/lib/flow-options";
import { t, tFromServer } from "@/lib/i18n";
import type { ControlProps } from "./control";

const names = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one) => typeof one === "string") : []);

/** A list to pick from. A value it does not have stays, and shows, until another is picked. */
export function Pick({ value, options, optional, onChange, label, describedBy }: { value: string; options: readonly { value: string; label: string }[]; optional?: boolean; onChange: (value: string | undefined) => void; label: string; describedBy?: string }) {
  return (
    <Select size="sm" className="w-full" value={value} aria-label={label} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value || undefined)}>
      {(optional || !value) && <option value="">{t(optional ? "eventChannels.edit.default" : "eventChannels.edit.choose")}</option>}
      {value && !options.some((one) => one.value === value) && <option value={value}>{value}</option>}
      {options.map((one) => <option key={one.value} value={one.value}>{one.label}</option>)}
    </Select>
  );
}

/** One checkbox for each, in the order they were picked in. A pick that is no longer offered can still be taken out. */
export function Checks({ picked, options, onChange, empty }: { picked: readonly string[]; options: readonly { value: string; label: string }[]; onChange: (value: string[] | undefined) => void; empty: string }) {
  const all = [...options, ...picked.filter((one) => !options.some(({ value }) => value === one)).map((value) => ({ value, label: value }))];
  const turn = (value: string, on: boolean) => { const next = on ? [...picked, value] : picked.filter((one) => one !== value); onChange(next.length ? next : undefined); };
  if (!all.length) return <p className="text-[13px] text-ink-secondary">{empty}</p>;
  return <div className="flex flex-col gap-1.5">{all.map(({ value, label }) => (
    <label key={value} className="flex min-w-0 items-start gap-2 text-[13px] leading-5 text-ink"><input type="checkbox" className="mt-1" checked={picked.includes(value)} onChange={(event) => turn(value, event.target.checked)} /><span className="min-w-0 break-words">{label}</span></label>
  ))}</div>;
}

const entryOptions = (entries: readonly CatalogEntry[]) => entries.map(({ name, label }) => ({ value: name, label: tFromServer(label, name) }));
const fieldOptions = (form: ControlProps["form"]) => sourceFields(form.content.flow).map((name) => ({ value: name, label: name }));

export const SwitchControl = ({ label, value, onChange }: ControlProps) => <Switch checked={value === true} aria-label={label} onClick={() => onChange(value === true ? undefined : true)} />;

export const ChoiceControl = ({ field, label, value, onChange, describedBy }: ControlProps) => (
  <Pick label={label} value={typeof value === "string" ? value : ""} optional={field.optional} onChange={onChange} describedBy={describedBy} options={(field.choices ?? []).map((one) => ({ value: one, label: tFromServer(field.choiceLabels?.[one], one) }))} />
);

export const FieldControl = ({ form, field, label, value, onChange, describedBy }: ControlProps) => (
  <Pick label={label} value={typeof value === "string" ? value : ""} optional={field.optional} onChange={onChange} describedBy={describedBy} options={fieldOptions(form)} />
);

export const FieldsControl = ({ form, value, onChange }: ControlProps) => <Checks picked={names(value)} options={fieldOptions(form)} onChange={onChange} empty={t("eventChannels.edit.noFields")} />;

export const EntriesControl = ({ form, field, value, onChange }: ControlProps) => <Checks picked={names(value)} options={entryOptions(form.catalog.lists[field.list!])} onChange={onChange} empty={t("eventChannels.edit.noFields")} />;

export const pickedEntry = (value: unknown): string => (typeof value === "string" ? value : isRecord(value) && typeof value.kind === "string" ? value.kind : "");

/** The entry alone: its own options are drawn by the form around it. */
export function EntryControl({ form, field, label, value, onChange, describedBy }: ControlProps) {
  const entries = form.catalog.lists[field.list!], name = pickedEntry(value), picked = entries.find((entry) => entry.name === name), help = tFromServer(picked?.help, "");
  return <>
    <Pick label={label} value={name} optional={field.optional} onChange={(next) => onChange(next && !field.writes ? { kind: next } : next)} describedBy={describedBy} options={entryOptions(entries)} />
    {help && <span className="text-[12px] leading-4 text-ink-secondary">{help}</span>}
  </>;
}
