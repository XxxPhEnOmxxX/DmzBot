import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";

import type { CatalogEntry, CatalogField } from "../../../../shared/event-channel";
import { freeName, isRecord, listedValues, type Options, sourceFields } from "@/lib/flow-options";
import { t, tFromServer } from "@/lib/i18n";
import type { ControlProps } from "./control";
import { Pick } from "./picks";
import { OptionForm } from "../OptionForm";

/** With a field whose values the flow lists, a value is picked, not typed. */
const listed = (fields: readonly CatalogField[], values: readonly string[]): CatalogField[] =>
  fields.map((field) => (values.length && field.control === "text" ? { ...field, control: "choice", choices: values, choiceLabels: {} } : field));
const keeps = (from: CatalogEntry | undefined, to: CatalogEntry | undefined, rule: Options): Options =>
  Object.fromEntries((to?.form ?? []).filter(({ name, control }) => rule[name] !== undefined && from?.form.some((one) => one.name === name && one.control === control)).map(({ name }) => [name, rule[name]]));

/** The ways out, in order: the first whose rules all hold is taken. */
export function CasesControl({ form, label, path, value, onChange }: ControlProps) {
  const cases = (Array.isArray(value) ? value.filter(isRecord) : []).map((one) => ({ port: String(one.port ?? ""), when: Array.isArray(one.when) ? one.when.filter(isRecord) : [] }));
  const { flow } = form.content, operators = form.catalog.lists.operators, fields = sourceFields(flow).map((name) => ({ value: name, label: name }));
  const put = (at: number, when: Options[]) => onChange(cases.map((one, index) => (index === at ? { ...one, when } : one)));
  const move = (at: number, by: number) => { const next = [...cases], [one] = next.splice(at, 1); next.splice(at + by, 0, one!); onChange(next); };
  const remove = (at: number) => {
    const from = `${form.node.id}.${cases[at]!.port}`, next = cases.filter((_one, index) => index !== at);
    onChange(next.length ? next : undefined, ...flow.links.filter(([one]) => one === from).map((link) => ({ unlink: link })));
  };
  return <div className="flex flex-col gap-3">
    <ol aria-label={label} className="flex flex-col gap-4">{cases.map(({ port, when }, at) => {
      const title = t("eventChannels.edit.rule", { number: at + 1 });
      return <li key={port} data-case={port} className="flex flex-col gap-2">
        <div className="flex items-center gap-1 text-[13px]"><span className="min-w-0 flex-1 font-medium text-ink">{title}</span>
          <button type="button" disabled={at === 0} aria-label={t("eventChannels.edit.earlier", { name: title })} onClick={() => move(at, -1)} className="ui-icon-button ui-button-ghost size-7"><ArrowUp size={14} aria-hidden="true" /></button>
          <button type="button" disabled={at === cases.length - 1} aria-label={t("eventChannels.edit.later", { name: title })} onClick={() => move(at, 1)} className="ui-icon-button ui-button-ghost size-7"><ArrowDown size={14} aria-hidden="true" /></button>
          <button type="button" aria-label={t("eventChannels.edit.takeOut", { name: title })} onClick={() => remove(at)} className="ui-icon-button ui-button-ghost size-7"><X size={14} aria-hidden="true" /></button>
        </div>
        {when.map((rule, index) => {
          const operator = operators.find(({ name }) => name === rule.is), change = (next: Options) => put(at, when.map((one, here) => (here === index ? next : one)));
          return <div key={index} data-rule={index} className="flex items-start gap-1 border-s-2 border-hairline ps-2.5"><div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {index > 0 && <span className="text-[12px] text-ink-secondary">{t("eventChannels.edit.and")}</span>}
            <Pick value={typeof rule.field === "string" ? rule.field : ""} label={t("eventChannels.edit.field")} options={fields} onChange={(next) => change({ ...rule, field: next })} />
            <Pick value={typeof rule.is === "string" ? rule.is : ""} label={t("eventChannels.edit.comparison")} options={operators.map(({ name, label: word }) => ({ value: name, label: tFromServer(word, name) }))} onChange={(is) => change({ field: rule.field, is, ...keeps(operator, operators.find(({ name }) => name === is), rule) })} />
            {operator && operator.form.length > 0 && <OptionForm key={`${operator.name} ${String(rule.field)}`} form={form} fields={listed(operator.form, listedValues(flow, String(rule.field)))} path={`${path}.${at}.when.${index}.`} options={rule} onPatch={(patch) => change(Object.fromEntries(Object.entries({ ...rule, ...patch }).filter(([, now]) => now !== null)))} />}
          </div>
          {when.length > 1 && <button type="button" aria-label={t("eventChannels.edit.takeOut", { name: `${title}, ${index + 1}` })} onClick={() => put(at, when.filter((_one, here) => here !== index))} className="ui-icon-button ui-button-ghost size-7"><X size={14} aria-hidden="true" /></button>}</div>;
        })}
        <button type="button" onClick={() => put(at, [...when, {}])} className="ui-button ui-button-sm ui-button-ghost -ms-2.5 self-start"><Plus size={14} aria-hidden="true" />{t("eventChannels.edit.addCondition")}</button>
      </li>;
    })}</ol>
    <button type="button" onClick={() => onChange([...cases, { port: freeName(cases.map(({ port }) => port), "rule"), when: [{}] }])} className="ui-button ui-button-sm self-start"><Plus size={14} aria-hidden="true" />{t("eventChannels.edit.addRule")}</button>
  </div>;
}
