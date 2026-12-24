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

/** The entry of "signals" the bot makes, with fields it gives; DmzBot makes the others, from what the subject keeps. */
export const BY_BOT = "bot";
/** Where a field is that is the type of the event itself. */
const TYPE_PLACE = "@type";
const isTypeField = (field: unknown): boolean => isRecord(field) && isRecord(field.path) && Object.values(field.path).includes(TYPE_PLACE);
const eachField = (fields: Options, change: (field: Options, name: string) => Options): Options =>
  Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, isRecord(field) ? change(field, name) : field]));
const listed = (field: Options): unknown[] => (Array.isArray(field.values) ? field.values : []);

/** The fields a bot may give with an event, and whether it gives them with this one. */
export const givenFields = (fields: Options, type: string): { name: string; given: boolean }[] =>
  Object.entries(fields).filter(([, field]) => !isTypeField(field)).map(([name, field]) => ({ name, given: isRecord(field) && isRecord(field.path) && Object.hasOwn(field.path, type) }));

/** The fields with exactly these ones given by the bot with an event. One it already gave keeps the name it goes by. */
export function withGiven(fields: Options, type: string, given: readonly string[]): Options {
  return eachField(fields, (field, name) => {
    const { [type]: had, ...rest } = isRecord(field.path) ? field.path : {};
    return given.includes(name) ? { ...field, path: { ...rest, [type]: had ?? name } } : had === undefined ? field : { ...field, path: rest };
  });
}

const says = (value: unknown, name: string): boolean => (typeof value === "object" && value !== null ? Object.values(value).some((one) => says(one, name)) : value === name);
/** The fields once a bot no longer gives any with an event. One that was only there goes too, unless another step names it:
 * then it stays, to be given another place. */
export function withoutGiven(flow: FlowDocument, fields: Options, type: string): Options {
  const homeless = (name: string, now: unknown) => fields[name] !== now && isRecord(now) && isRecord(now.path) && !Object.keys(now.path).length;
  return Object.fromEntries(Object.entries(withGiven(fields, type, [])).filter(([name, now]) => !homeless(name, now) || flow.nodes.some((node) => !isRecord(node.fields) && says(node, name))));
}

/** The fields once an event from inside comes or goes: the one that is the type of the event lists it, or no longer does. */
export const withType = (fields: Options, type: string): Options =>
  eachField(fields, (field) => (isTypeField(field) && !listed(field).includes(type) ? { ...field, values: [...listed(field), type] } : field));
export const withoutType = (flow: FlowDocument, fields: Options, type: string): Options =>
  eachField(withoutGiven(flow, fields, type), (field) => (isTypeField(field) ? { ...field, values: listed(field).filter((one) => one !== type) } : field));

export const hasTypeField = (fields: Options): boolean => Object.values(fields).some(isTypeField);
/** The fields and one more, which the rules tell the types of event apart by. An event from outside has no type where the
 * source names none, so there the field may be missing. */
export function withTypeField(fields: Options, outside: readonly string[], inside: readonly string[]): Options {
  let name = "eventType";
  for (let at = 2; Object.hasOwn(fields, name); at++) name = `eventType${at}`;
  return { ...fields, [name]: { kind: "choice", values: [...outside, ...inside], path: { "*": TYPE_PLACE }, ...(outside.length ? {} : { optional: true }) } };
}

/** The types of event that rules still name and the field they read no longer lists. */
export function typesGone(flow: FlowDocument, fields: Options): string[] {
  const types = new Map(Object.entries(fields).flatMap(([name, field]) => (isTypeField(field) ? [[name, listed(field as Options)] as const] : [])));
  const gone = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!isRecord(value)) return;
    const known = typeof value.field === "string" ? types.get(value.field) : undefined;
    if (!known) return Object.values(value).forEach(walk);
    for (const one of [value.value].flat()) if (typeof one === "string" && one && !known.includes(one)) gone.add(one);
  };
  if (types.size) walk(flow.nodes);
  return [...gone];
}

export interface AskedField { /** The name the bot gives it by. */ at: string; kind: string; values: string[] }
/** The types of event the flow takes from inside, each with what whoever makes it has to give. */
export function insideTypes(flow: FlowDocument): { type: string; fields: AskedField[] }[] {
  return flow.nodes.flatMap(({ internal, fields }) => (isRecord(internal) ? Object.entries(internal) : []).map(([type, options]) => ({
    type, fields: isRecord(options) && options.kind === BY_BOT && isRecord(fields) ? Object.values(fields).flatMap((field) => {
      const at = isRecord(field) && isRecord(field.path) && Object.hasOwn(field.path, type) ? field.path[type] : undefined;
      return typeof at === "string" && at && at !== TYPE_PLACE ? [{ at, kind: String((field as Options).kind), values: listed(field as Options).map(String) }] : [];
    }) : [],
  })));
}
