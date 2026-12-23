import type { OperatorEntry } from "../contract.ts";

export const isNull: OperatorEntry = {
  name: "null", since: "0.2.0", kinds: null,
  options: () => ({}), form: [], approval: {},
  guide: { line: "The field is null or empty.", detail: "A field missing from the body is an unexpected format instead, unless the flow marks it `optional`." },
  examples: { valid: {}, invalid: {"value": null} },
  test: ({ value }) => value === null,
};
