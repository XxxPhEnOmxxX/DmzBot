import type { ReadEntry } from "./contract.ts";

const none = { options: () => ({}), form: [], approval: {} };
const iso = (text: string, unit: number): string => {
  const at = new Date(/^-?\d{1,15}(?:\.\d{1,9})?$/.test(text) ? Number(text) * unit : NaN);
  return Number.isNaN(at.getTime()) || at.getUTCFullYear() > 9_999 || at.getUTCFullYear() < 0 ? text : at.toISOString();
};

/** Applied in this order, whatever order a flow writes. */
export const read: readonly ReadEntry[] = [
  { ...none, name: "trim", since: "0.2.0", guide: { line: "Drops spaces around the value.", detail: "\"  a b \" is read as \"a b\"." }, examples: { valid: {}, invalid: { side: "left" } }, apply: (text) => text.trim(), samples: [["  a b ", "a b"]] },
  { ...none, name: "lowercase", since: "0.2.0", guide: { line: "Reads capitals as small letters.", detail: "\"North\" is read as \"north\"." }, examples: { valid: {}, invalid: { locale: "tr" } }, apply: (text) => text.toLowerCase(), samples: [["São", "são"]] },
  { ...none, name: "digits", since: "0.2.0", guide: { line: "Keeps only the digits.", detail: "\"+55 (11) 0000\" is read as \"55110000\"." }, examples: { valid: {}, invalid: { length: 4 } }, apply: (text) => text.replace(/\D/g, ""), samples: [["+55 (11) 0000", "55110000"], ["none", ""]] },
  { ...none, name: "epoch-seconds", since: "0.2.0", kinds: ["date"], guide: { line: "Reads a number of seconds since 1970 as a date.", detail: "Only for a date field. A date already written as one stays as it is, so rules still compare with a plain date." }, examples: { valid: {}, invalid: { zone: "UTC" } }, apply: (text) => iso(text, 1_000), samples: [["1798070400", "2026-12-24T00:00:00.000Z"], ["2026-12-24", "2026-12-24"]] },
  { ...none, name: "epoch-ms", since: "0.2.0", kinds: ["date"], guide: { line: "Reads a number of milliseconds since 1970 as a date.", detail: "Only for a date field. A date already written as one stays as it is, so rules still compare with a plain date." }, examples: { valid: {}, invalid: { zone: "UTC" } }, apply: (text) => iso(text, 1), samples: [["1798070400000", "2026-12-24T00:00:00.000Z"]] },
];
