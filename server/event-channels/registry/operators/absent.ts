import type { OperatorEntry } from "../contract.ts";

export const absent: OperatorEntry = {
  name: "absent", since: "0.2.0", kinds: null,
  options: () => ({}), form: [],
  guide: { line: "The body does not have the field.", detail: "The one operator that takes a missing field without calling it an unexpected format." },
  examples: { valid: {}, invalid: {"value": true} },
};
