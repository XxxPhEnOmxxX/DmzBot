import type { OperatorEntry } from "../contract.ts";
import { oneValue } from "./values.ts";

export const notEquals: OperatorEntry = {
  name: "not-equals", since: "0.2.0", kinds: null,
  ...oneValue,
  guide: { line: "The field is not this value.", detail: "`value` is one value, never another field. A null field is not equal to any value." },
  examples: { valid: {"value": "done"}, invalid: {} },
  test: ({ value, constants }) => value !== constants[0],
};
