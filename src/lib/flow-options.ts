// An option of a step by its dotted name ("event.id"), and the edit that changes it: an edit replaces whole options.
import type { CatalogField, FlowDocument } from "../../shared/event-channel";

export type Options = Record<string, unknown>;
export const isRecord = (value: unknown): value is Options => typeof value === "object" && value !== null && !Array.isArray(value);
export const optionAt = (options: Options, name: string): unknown => name.split(".").reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), options);

/** The option as an edit sets it, with the rest of its group; undefined takes it away, and a group left empty goes too. */
export function optionPatch(options: Options, name: string, value: unknown): Options {
  const [key, ...rest] = name.split(".") as [string, ...string[]];
  if (!rest.length) return { [key]: value ?? null };
  const group = isRecord(options[key]) ? options[key] : {}, next = applyPatch(group, optionPatch(group, rest.join("."), value));
  return { [key]: Object.keys(next).length ? next : null };
}

export const applyPatch = (options: Options, patch: Options): Options => Object.fromEntries(Object.entries({ ...options, ...patch }).filter(([, value]) => value !== null));

/** Takes away the options of a form: another entry was picked beside them. */
export const withoutForm = (form: readonly CatalogField[]): Options => Object.fromEntries(form.map(({ name }) => [name.split(".")[0]!, null]));

/** The names of the fields the flow's source reads. */
export function sourceFields(flow: FlowDocument): string[] {
  return flow.nodes.flatMap((node) => (isRecord(node.fields) ? Object.keys(node.fields) : []));
}

/** The values the flow lists for a field, when it lists them. */
export function listedValues(flow: FlowDocument, name: string): string[] {
  const found = flow.nodes.map(({ fields }) => (isRecord(fields) ? fields[name] : undefined)).find(isRecord);
  return Array.isArray(found?.values) ? found.values.map(String) : [];
}

/** The first of "bot", "bot-2", … that is not taken. */
export function freeName(taken: Iterable<string>, base: string): string {
  const all = new Set(taken);
  for (let at = 1; ; at++) { const name = at === 1 ? base : `${base}-${at}`; if (!all.has(name)) return name; }
}
