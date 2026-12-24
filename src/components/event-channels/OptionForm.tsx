import { type ComponentType, useId, useState } from "react";

import type { CatalogField, FormControl } from "../../../shared/event-channel";
import type { ChannelEdit } from "../../../shared/event-channel-edits";
import { isRecord, optionAt, optionPatch, type Options, withoutForm } from "@/lib/flow-options";
import { problemText } from "@/lib/flow-words";
import { t, tFromServer } from "@/lib/i18n";
import type { ControlProps, StepForm } from "./controls/control";
import { CasesControl } from "./controls/cases";
import { NamedEntriesControl } from "./controls/entries";
import { NamedFieldsControl, PathsControl } from "./controls/fields";
import { ChoiceControl, EntriesControl, EntryControl, FieldControl, FieldsControl, pickedEntry, SwitchControl } from "./controls/picks";
import { DestinationsControl, SlotControl } from "./controls/slots";
import { DurationControl, HoursControl, JsonControl, LongTextControl, NumberControl, TextControl, TextsControl } from "./controls/typed";

/** `group`: several fields under one name, so the name is a legend and not a label. */
const CONTROLS: Record<FormControl, { control: ComponentType<ControlProps>; group?: true }> = {
  text: { control: TextControl }, "long-text": { control: LongTextControl }, number: { control: NumberControl }, texts: { control: TextsControl }, json: { control: JsonControl }, path: { control: TextControl },
  choice: { control: ChoiceControl }, entry: { control: EntryControl }, field: { control: FieldControl },
  hours: { control: HoursControl, group: true }, duration: { control: DurationControl, group: true }, switch: { control: SwitchControl, group: true }, paths: { control: PathsControl, group: true },
  slot: { control: SlotControl, group: true }, entries: { control: EntriesControl, group: true }, fields: { control: FieldsControl, group: true }, "named-fields": { control: NamedFieldsControl, group: true }, "named-entries": { control: NamedEntriesControl, group: true },
  cases: { control: CasesControl, group: true }, destinations: { control: DestinationsControl, group: true },
};

interface OptionFormProps {
  form: StepForm;
  fields: readonly CatalogField[];
  /** What comes before each name where these options are in the step: "" or "auth.". */
  path?: string;
  options: Options;
  /** Null takes an option away. */
  onPatch: (patch: Options, ...more: ChannelEdit[]) => void;
}

/** The options of a step or of an entry picked in it, from the catalog. The ones left out wait under "More options". */
export function OptionForm({ form, fields, path = "", options, onPatch }: OptionFormProps) {
  // Settled when it opens: an option does not move from under the hands of who is filling it in.
  const [apart] = useState(() => new Set(fields.filter(({ name, optional }) => optional && optionAt(options, name) === undefined).map(({ name }) => name)));
  const row = (field: CatalogField) => <Option key={field.name} {...{ form, field, path, options, onPatch }} />;
  const later = fields.filter(({ name }) => apart.has(name));
  return <div className="flex flex-col gap-4">
    {fields.filter(({ name }) => !apart.has(name)).map(row)}
    {later.length > 0 && <details><summary className="cursor-pointer select-none text-[13px] font-medium text-ink-secondary hover:text-ink">{t("eventChannels.edit.more")}</summary><div className="mt-3 flex flex-col gap-4">{later.map(row)}</div></details>}
  </div>;
}

function Option({ form, field, path, options, onPatch }: Omit<OptionFormProps, "fields" | "path"> & { field: CatalogField; path: string }) {
  const id = useId(), place = path + field.name, value = optionAt(options, field.name), { control: Control, group } = CONTROLS[field.control], label = tFromServer(field.label, field.name);
  const picked = field.control === "entry" ? form.catalog.lists[field.list!].find(({ name }) => name === pickedEntry(value)) : undefined, beside = field.writes === "beside";
  const inside = (option: string) => (picked && !beside ? picked.form.some(({ name }) => option === `${place}.${name}` || option.startsWith(`${place}.${name}.`)) : false);
  const wrong = [...new Set(form.problems.filter(({ option = "" }) => (option === place || option.startsWith(`${place}.`)) && !inside(option)).map(problemText))];
  const onChange: ControlProps["onChange"] = (next, ...more) => onPatch({ ...(beside && picked ? withoutForm(picked.form) : {}), ...optionPatch(options, field.name, next) }, ...more);
  const control = <Control key={beside ? undefined : place} {...{ form, field, label, value, onChange }} path={place} describedBy={wrong.length ? id : undefined} />;
  return <div data-option={place} className="flex flex-col gap-1.5">
    {group ? <div role="group" aria-label={label} className="flex flex-col gap-1.5"><span className="text-[13px] font-medium leading-[18px] text-ink">{label}</span>{control}</div>
      : <label className="flex flex-col gap-1.5"><span className="text-[13px] font-medium leading-[18px] text-ink">{label}</span>{control}</label>}
    {wrong.length > 0 && <p id={id} className="text-[12px] text-danger">{wrong.join(" ")}</p>}
    {picked && picked.form.length > 0 && <div className="mt-2.5 border-s border-hairline/60 ps-3">
      {beside ? <OptionForm key={picked.name} form={form} fields={picked.form} path={path} options={options} onPatch={onPatch} />
        : <OptionForm key={picked.name} form={form} fields={picked.form} path={`${place}.`} options={isRecord(value) ? value : {}} onPatch={(patch, ...more) => onChange(Object.fromEntries(Object.entries({ ...(isRecord(value) ? value : {}), ...patch }).filter(([, now]) => now !== null)), ...more)} />}
    </div>}
  </div>;
}
