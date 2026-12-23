import { z } from "zod";

import type { KindEntry } from "./contract.ts";

const none = { options: () => ({}), form: [], approval: {} };
const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)(Z|[+-]\d{2}:?\d{2})?)?$/;

/** An ISO 8601 date as an instant, written so that later dates sort later; UTC when it names no zone. */
export function isoDate(raw: unknown): string | null {
  const match = typeof raw === "string" ? DATE.exec(raw) : null;
  if (!match) return null;
  const [, year, month, day, time = "00:00", zone = "Z"] = match;
  if (new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).toISOString().slice(0, 10) !== `${year}-${month}-${day}`) return null;
  const at = new Date(`${year}-${month}-${day}T${time}${zone.replace(/^([+-]\d{2}):?(\d{2})$/, "$1:$2")}`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

const text = (raw: unknown): string | null => (typeof raw === "string" ? raw : typeof raw === "number" && Number.isFinite(raw) ? String(raw) : null);

export const kinds: readonly KindEntry[] = [
  {
    ...none, name: "id", since: "0.2.0", keepable: true, guide: { line: "A short code.", detail: "Up to 64 letters, digits and . _ : -, or a whole number." },
    examples: { valid: {}, invalid: { length: 3 } },
    parse: (raw) => { const id = typeof raw === "number" && !Number.isSafeInteger(raw) ? null : text(raw); return id !== null && /^[A-Za-z0-9._:-]{1,64}$/.test(id) ? id : null; },
    samples: { takes: [[501, "501"], ["a-1:b", "a-1:b"]], refuses: ["a b", 1.5, true, {}, "x".repeat(65)] },
  },
  {
    ...none, name: "number", since: "0.2.0", keepable: true, guide: { line: "A number.", detail: "A JSON number, or text with a plain decimal such as \"-12.5\"." },
    examples: { valid: {}, invalid: { unit: "kg" } },
    parse: (raw) => { const value = typeof raw === "string" ? (/^-?\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : NaN) : raw; return typeof value === "number" && Number.isFinite(value) ? value : null; },
    samples: { takes: [[-1.5, -1.5], ["10", 10]], refuses: ["1,5", "1e3", " 1", "ten", true] },
  },
  {
    ...none, name: "boolean", since: "0.2.0", keepable: true, guide: { line: "Yes or no.", detail: "true or false, also written as text." },
    examples: { valid: {}, invalid: { yes: "Y" } },
    parse: (raw) => (raw === true || raw === "true" ? true : raw === false || raw === "false" ? false : null),
    samples: { takes: [[true, true], ["false", false]], refuses: [1, "yes"] },
  },
  {
    ...none, name: "date", since: "0.2.0", keepable: true, guide: { line: "A date, with or without a time.", detail: "ISO 8601, compared as an instant: UTC when it names no zone, midnight UTC when it names no time. For a number, add the epoch-seconds or epoch-ms reading." },
    examples: { valid: {}, invalid: { zone: "UTC" } }, parse: isoDate,
    samples: { takes: [["2026-12-22", "2026-12-22T00:00:00.000Z"], ["2026-12-22T10:00:00+0100", "2026-12-22T09:00:00.000Z"]], refuses: ["22/12/2026", "2026-13-01", 1798070400, "2026-12-22T25:00"] },
  },
  {
    name: "choice", since: "0.2.0", keepable: true, options: () => ({ values: z.array(z.string().min(1).max(200)).min(1).max(100) }), form: [{ name: "values", control: "texts" }],
    approval: { values: (before, after, use) => (use.guards && (before as string[] | undefined)?.some((value) => !(after as string[]).includes(value)) ? [{ case: "loosen" }] : []) },
    guide: { line: "One of a few values the flow lists.", detail: "`values` lists every value the system may send. Any other is an unexpected format." },
    examples: { valid: { values: ["open", "done"] }, invalid: { values: [] } },
    parse: (raw, options) => { const value = text(raw); return value !== null && (options.values as string[]).includes(value) ? value : null; },
    constants: (options) => options.values as string[],
    samples: { takes: [["open", "open"]], refuses: ["Open", "", null] },
  },
  {
    ...none, name: "text", since: "0.2.0", keepable: false, guide: { line: "Text someone wrote.", detail: "Counts as someone else's words: putting it in a notice asks a person first, and it is never kept on the subject." },
    examples: { valid: {}, invalid: { max: 10 } }, parse: text,
    samples: { takes: [["any words", "any words"], [7, "7"]], refuses: [{}, true, []] },
  },
];
