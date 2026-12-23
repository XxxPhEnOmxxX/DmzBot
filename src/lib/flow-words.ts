// A step in words, from the catalog alone, for the board, the list, the panel and the test to say the same.
import { type CatalogField, type ChannelCatalog, type FlowDocument, type FlowNode, type FlowProblem } from "../../shared/event-channel";
import { activeLocale, t } from "@/lib/i18n";
import { stepEntry } from "@/lib/flow-links";
import { en, type LocaleKey } from "@/locales";

const known = (key: string): key is LocaleKey => Object.hasOwn(en, key);
const word = (key: string | undefined, fallback: string): string => (key !== undefined && known(key) ? t(key) : fallback);
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): string => [value].flat().filter((one) => ["string", "number", "boolean"].includes(typeof one)).join(", ");
const optionAt = (node: FlowNode, name: string): unknown => name.split(".").reduce<unknown>((value, key) => (record(value) ? value[key] : undefined), node);

/** Milliseconds as a person says them: minutes when they are whole, else seconds. */
export function durationText(ms: number): string {
  const whole = ms >= 60_000 && ms % 60_000 === 0;
  return new Intl.NumberFormat(activeLocale(), { style: "unit", unit: whole ? "minute" : "second", unitDisplay: "short", maximumFractionDigits: 3 }).format(ms / (whole ? 60_000 : 1_000));
}

function valueText(catalog: ChannelCatalog, field: CatalogField, value: unknown): string {
  switch (field.control) {
    case "choice": return word(field.choiceLabels?.[String(value)], list(value));
    case "entry": {
      const name = record(value) ? value.kind : value;
      return typeof name === "string" && field.list ? word(catalog.lists[field.list].find((one) => one.name === name)?.label, name) : "";
    }
    case "duration": return typeof value === "number" ? durationText(value) : "";
    case "named-fields": return record(value) ? Object.keys(value).join(", ") : "";
    case "destinations": return Array.isArray(value) ? value.filter(record).map(({ value: when, slot }) => (when === undefined ? list(slot) : `${list(when)} → ${list(slot)}`)).join(", ") : "";
    case "long-text": case "cases": case "json": case "paths": case "switch": return "";
    default: return list(value);
  }
}

/** Its first two required options that have a value, in words. */
export function stepSummary(catalog: ChannelCatalog, node: FlowNode): { label: string; value: string }[] {
  return (stepEntry(catalog, node)?.form ?? []).filter(({ optional }) => !optional).flatMap((field) => {
    const value = valueText(catalog, field, optionAt(node, field.name));
    return value ? [{ label: word(field.label, field.name), value }] : [];
  }).slice(0, 2);
}

export const typeName = (catalog: ChannelCatalog, type: string): string => word(stepEntry(catalog, { type })?.label, type);

/** The name a person gave it, or its type; with another of that type in the flow, also what sets it apart. */
export function stepName(catalog: ChannelCatalog, flow: FlowDocument, node: FlowNode): string {
  if (typeof node.name === "string" && node.name.trim()) return node.name;
  const type = typeName(catalog, node.type), [first] = stepSummary(catalog, node);
  return first && flow.nodes.filter((one) => one.type === node.type).length > 1 ? `${type}: ${first.value}` : type;
}

export function wayText(catalog: ChannelCatalog, node: FlowNode, way: string): string {
  const entry = stepEntry(catalog, node), ways = entry?.ways;
  if (!ways || !("each" in ways)) return word(entry?.wayLabels?.[way], way);
  const items = node[ways.each], one = Array.isArray(items) ? items.filter(record).find((item) => item[ways.name] === way) : undefined;
  const rules = (Array.isArray(one?.when) ? one.when : []).filter(record).map(({ field, is, ...rest }) =>
    [list(field), word(catalog.lists.operators.find(({ name }) => name === is)?.label, list(is)), ...Object.values(rest).map(list)].filter(Boolean).join(" "));
  return new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(rules) || way;
}

/** A problem as a person reads it: the server's own message is English, for a bot. */
export const problemText = ({ code, name = "" }: FlowProblem): string => t(`eventChannels.board.problem.${code}`, { name });
