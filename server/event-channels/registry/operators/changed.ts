import type { OperatorEntry } from "../contract.ts";

export const changed: OperatorEntry = {
  name: "changed", since: "0.2.0", kinds: null, needsKept: true,
  options: () => ({}), form: [],
  guide: { line: "The field is not what it was in the last event.", detail: "Only for a field in the subject's `keep`. False for the first event of a subject." },
  examples: { valid: {}, invalid: {"from": "open"} },
};
