// The messages the service approved beforehand. Only those of words alone are sent here; the rest are listed with what is
// against them.
import type { MessageTemplate } from "../driver.ts";

/** `named`: its fields go by their names, and not in their order. */
export interface OfficialTemplate extends MessageTemplate { named: boolean }

type Fields = Record<string, unknown>;
const fieldsOf = (value: unknown): Fields => (typeof value === "object" && value !== null ? value as Fields : {});
const words = (value: unknown): string => (typeof value === "string" ? value : "");
const FIELD = /\{\{(\w+)\}\}/g;

/** Null for what has no name to be asked for by. */
export function templateOf(value: unknown): OfficialTemplate | null {
  const { name, language, category, status, parameter_format: format, components } = fieldsOf(value);
  if (!words(name) || !words(language)) return null;
  const parts = Array.isArray(components) ? components.map(fieldsOf) : [], kind = (part: Fields) => words(part.type).toUpperCase(), of = (type: string) => words(parts.find((part) => kind(part) === type)?.text);
  const body = of("BODY"), header = of("HEADER"), footer = of("FOOTER"), named = words(format).toUpperCase() === "NAMED";
  const found = [...new Set([...body.matchAll(FIELD)].map(([, field]) => field!))], fields = named ? found : found.sort((a, b) => Number(a) - Number(b));
  const known = parts.every((part) => ["BODY", "FOOTER"].includes(kind(part)) || (kind(part) === "HEADER" && words(part.format).toUpperCase() === "TEXT"));
  const fits = known && body !== "" && !`${header}${body.replace(FIELD, "")}${footer}`.includes("{{") && (named || fields.every((field, at) => field === String(at + 1)))
    && (named || ["", "POSITIONAL"].includes(words(format).toUpperCase())) && words(category).toUpperCase() !== "AUTHENTICATION";
  const state = words(status).toUpperCase();
  return {
    name: words(name), language: words(language), category: words(category).toLowerCase(), text: [header, body, footer].filter(Boolean).join("\n\n"),
    fields, usable: !fits ? "unsupported" : state === "APPROVED" ? true : "state", state, named,
  };
}

/** What asks the service for it with these values; null where one is missing. */
export function asked({ name, language, fields, named }: OfficialTemplate, values: Readonly<Record<string, string>>): object | null {
  if (!fields.every((field) => Object.hasOwn(values, field) && values[field]!.trim())) return null;
  const parameters = fields.map((field) => ({ type: "text", ...(named ? { parameter_name: field } : {}), text: values[field]! }));
  return { name, language: { code: language }, ...(parameters.length ? { components: [{ type: "body", parameters }] } : {}) };
}
