import type { FlowScalar } from "../../../shared/event-channel.ts";
import type { ChannelLists, NamedField } from "./contract.ts";
import { findEntry } from "./schema.ts";

export type FieldReading = { is: "value"; value: FlowScalar } | { is: "null" | "missing" | "mismatch" | "not-in-type" };

/** A raw value as the flow's rules see it: cleaned in the list's order, not the flow's, then read as its kind. Nothing
 * left is null, since a form sends an empty field for one nobody filled. */
export function readValue(lists: ChannelLists, field: NamedField, raw: unknown): FieldReading {
  let value = raw;
  if (field.read?.length && (typeof raw === "string" || typeof raw === "number")) {
    value = lists.read.filter((entry) => field.read!.includes(entry.name)).reduce((text, entry) => entry.apply(text), String(raw));
  }
  if (value === null || value === "") return { is: "null" };
  const parsed = findEntry(lists, "kinds", field.kind)?.parse(value, field);
  return parsed === null || parsed === undefined ? { is: "mismatch" } : { is: "value", value: parsed };
}

/** Where a type of event has the field: its own place, or the one for the rest. */
export const pathFor = (path: Record<string, string>, type: string | null): string | undefined =>
  type !== null && Object.hasOwn(path, type) ? path[type] : path["*"];
