import { useId, useState } from "react";
import { Plus, X } from "lucide-react";

import { isRecord, optionAt, type Options } from "@/lib/flow-options";
import { t, tFromServer } from "@/lib/i18n";
import type { ControlProps } from "./control";
import { EntriesControl, Pick, SwitchControl } from "./picks";
import { TextControl, TextsControl } from "./typed";
import { OptionForm } from "../OptionForm";
import { CHANNEL_INPUT } from "../field";

const ANY = "*", NAME = /^[a-z][A-Za-z0-9_]{0,39}$/;

/** The same thing in a different place for some types of event: one control for each type named, "*" for the rest. */
function ByType({ control: Control, value, onChange, ...props }: ControlProps & { control: typeof TextControl; value: Options }) {
  const types = optionAt(props.form.node, "event.types"), named = Object.keys(value).length ? Object.keys(value) : [ANY];
  const left = [ANY, ...(Array.isArray(types) ? types.map(String) : [])].filter((type) => !named.includes(type)), word = (type: string) => (type === ANY ? t("eventChannels.edit.anyType") : type);
  const put = (type: string, one: unknown) => onChange({ ...value, [type]: one ?? "" });
  return <div className="flex flex-col gap-2">
    {named.map((type) => (
      <div key={type} className="flex flex-col gap-1">
        {(named.length > 1 || type !== ANY) && <span className="flex items-center justify-between gap-2 text-[12px] text-ink-secondary"><span dir="auto" className="min-w-0 break-words">{word(type)}</span>
          {named.length > 1 && <button type="button" aria-label={t("eventChannels.edit.takeOut", { name: word(type) })} onClick={() => onChange(Object.fromEntries(Object.entries(value).filter(([one]) => one !== type)))} className="ui-icon-button ui-button-ghost size-6"><X size={12} aria-hidden="true" /></button>}</span>}
        <label><span className="sr-only">{named.length > 1 ? `${props.label}: ${word(type)}` : props.label}</span><Control {...props} value={value[type]} onChange={(one) => put(type, one)} /></label>
      </div>
    ))}
    {left.length > 0 && <Pick value="" label={t("eventChannels.edit.otherPlace")} options={left.map((type) => ({ value: type, label: word(type) }))} onChange={(type) => { if (type) put(type, ""); }} />}
  </div>;
}

/** Places that together make one id: a list, or a list for each type of event. */
export function PathsControl({ value, onChange, ...props }: ControlProps) {
  const each: Options = isRecord(value) ? value : { [ANY]: value };
  return <ByType {...props} control={TextsControl} value={each} onChange={(next) => {
    const now = next as Options, only = Object.keys(now).length === 1 && ANY in now;
    onChange(only ? (Array.isArray(now[ANY]) ? now[ANY] : undefined) : Object.fromEntries(Object.entries(now).map(([type, one]) => [type, Array.isArray(one) ? one : []])));
  }} />;
}

/** The fields the source reads: each has a name the other steps use, a kind and a place. */
export function NamedFieldsControl({ form, field, path, value, onChange }: ControlProps) {
  const fields = isRecord(value) ? value : {}, [adding, setAdding] = useState(""), [open, setOpen] = useState<string | null>(null), wrongId = useId();
  const kinds = form.catalog.lists.kinds, name = adding.trim(), wrong = name !== "" && (!NAME.test(name) || Object.hasOwn(fields, name));
  const put = (one: string, change: Options) => onChange({ ...fields, [one]: Object.fromEntries(Object.entries({ ...(isRecord(fields[one]) ? fields[one] : {}), ...change }).filter(([, now]) => now !== undefined && now !== null)) });
  const add = () => { if (!name || wrong) return; onChange({ ...fields, [name]: { kind: "text", path: { [ANY]: name } } }); setAdding(""); setOpen(name); };
  const sub = (control: ControlProps["field"]["control"], one: string, key: string) => ({ form, field: { ...field, name: key, control, list: "read" as const }, path: `${path}.${one}.${key}` });
  return <div className="flex flex-col gap-2">
    <ul className="flex flex-col divide-y divide-hairline/40">{Object.entries(fields).map(([one, raw]) => {
      const now = isRecord(raw) ? raw : {}, kind = kinds.find((entry) => entry.name === now.kind), wrongHere = form.problems.some(({ option = "" }) => option === `${path}.${one}` || option.startsWith(`${path}.${one}.`));
      return <li key={one} data-field={one} className="py-1.5">
        <button type="button" aria-expanded={open === one} onClick={() => setOpen(open === one ? null : one)} className="flex w-full items-baseline justify-between gap-3 py-1 text-start text-[13px]">
          <span dir="auto" className="min-w-0 break-words font-medium text-ink">{one}</span><span className={wrongHere ? "text-danger" : "text-ink-secondary"}>{wrongHere ? t("eventChannels.edit.check") : tFromServer(kind?.label, String(now.kind ?? ""))}</span>
        </button>
        {open === one && <div className="flex flex-col gap-3 pb-2 pt-1">
          <label className="flex flex-col gap-1.5 text-[13px] text-ink">{t("eventChannels.edit.kind")}<Pick label={t("eventChannels.edit.kind")} value={kind?.name ?? ""} options={kinds.map((entry) => ({ value: entry.name, label: tFromServer(entry.label, entry.name) }))} onChange={(next) => onChange({ ...fields, [one]: { kind: next, path: now.path, ...(now.read ? { read: now.read } : {}), ...(now.personal ? { personal: true } : {}), ...(now.optional ? { optional: true } : {}) } })} /></label>
          {kind && kind.form.length > 0 && <OptionForm key={kind.name} form={form} fields={kind.form} path={`${path}.${one}.`} options={now} onPatch={(patch) => put(one, patch)} />}
          <div role="group" aria-label={t("eventChannels.edit.place")} className="flex flex-col gap-1.5 text-[13px] text-ink">{t("eventChannels.edit.place")}<ByType {...sub("path", one, "path")} label={t("eventChannels.edit.place")} control={TextControl} value={isRecord(now.path) ? now.path : {}} onChange={(next) => put(one, { path: next })} /></div>
          <div role="group" aria-label={t("eventChannels.edit.clean")} className="flex flex-col gap-1.5 text-[13px] text-ink">{t("eventChannels.edit.clean")}<EntriesControl {...sub("entries", one, "read")} label={t("eventChannels.edit.clean")} value={now.read} onChange={(next) => put(one, { read: next })} /></div>
          {(["personal", "optional"] as const).map((key) => <div key={key} className="flex items-center justify-between gap-3 text-[13px] text-ink"><span>{t(`eventChannels.edit.${key}`)}</span><SwitchControl {...sub("switch", one, key)} label={t(`eventChannels.edit.${key}`)} value={now[key]} onChange={(next) => put(one, { [key]: next })} /></div>)}
          <button type="button" onClick={() => onChange(Object.keys(fields).length > 1 ? Object.fromEntries(Object.entries(fields).filter(([other]) => other !== one)) : undefined)} className="ui-button ui-button-sm ui-button-ghost -ms-2.5 self-start text-danger">{t("eventChannels.edit.removeField")}</button>
        </div>}
      </li>;
    })}</ul>
    <div className="flex gap-2">
      <input type="text" value={adding} aria-label={t("eventChannels.edit.fieldName")} placeholder={t("eventChannels.edit.fieldName")} spellCheck={false} autoComplete="off" aria-invalid={wrong || undefined} aria-describedby={wrong ? wrongId : undefined}
        onChange={(event) => setAdding(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); add(); } }} className={CHANNEL_INPUT} />
      <button type="button" disabled={!name || wrong} onClick={add} className="ui-button ui-button-sm shrink-0"><Plus size={14} aria-hidden="true" />{t("eventChannels.edit.addField")}</button>
    </div>
    {wrong && <p id={wrongId} role="alert" className="text-[12px] text-danger">{t(Object.hasOwn(fields, name) ? "eventChannels.edit.fieldTaken" : "eventChannels.edit.fieldNameWrong")}</p>}
  </div>;
}
