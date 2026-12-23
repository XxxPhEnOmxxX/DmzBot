import type { OperatorEntry } from "../contract.ts";

export const filled: OperatorEntry = {
  name: "filled", since: "0.2.0", kinds: null,
  options: () => ({}), form: [], approval: {},
  guide: { line: "The field has a value.", detail: "True for any value that is not null." },
  examples: { valid: {}, invalid: {"value": true} },
  test: ({ value }) => value !== null,
};
