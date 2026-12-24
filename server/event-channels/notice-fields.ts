// The fields of an event that go in a notice, and the ones left out with the reason.
import type { FlowScalar } from "../../shared/event-channel.ts";
import type { NamedField } from "./registry/contract.ts";
import type { FieldReading } from "./source-fields.ts";

export type NoticeField = { name: string; value: FlowScalar | null } | { name: string; omitted: "missing" | "unexpected-kind" | "looks-personal" };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONES = [/^\+\d(?:[\s().-]*\d){7,14}$/, /^\(?\d{2}\)?[\s.-]+9?\d{4}[\s.-]?\d{4}$/, /^\(\d{2}\)9?\d{4}[\s.-]?\d{4}$/, /^55\d{10,11}$/];

/** A net under the flow's own marks, not the classification: whoever sets the flow up marks what is personal. */
export const looksPersonal = (value: FlowScalar): boolean => typeof value === "string" && (EMAIL.test(value.trim()) || PHONES.some((phone) => phone.test(value.trim())));

export function noticeFields(names: readonly string[], fields: Readonly<Record<string, NamedField>>, readings: Readonly<Record<string, FieldReading>>): NoticeField[] {
  return names.flatMap((name): NoticeField[] => {
    const reading = readings[name]!;
    if (reading.is === "not-in-type") return [];
    if (reading.is === "null") return [{ name, value: null }];
    if (reading.is !== "value") return [{ name, omitted: reading.is === "missing" ? "missing" : "unexpected-kind" }];
    return [!fields[name]!.personal && looksPersonal(reading.value) ? { name, omitted: "looks-personal" } : { name, value: reading.value }];
  });
}
