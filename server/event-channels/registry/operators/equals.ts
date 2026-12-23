import type { OperatorEntry } from "../contract.ts";
import { oneValue } from "./values.ts";

export const equals: OperatorEntry = {
  name: "equals", since: "0.2.0", kinds: null,
  ...oneValue,
  guide: { line: "The field is this value.", detail: "`value` is one value, never another field. It is read as the field is." },
  examples: { valid: {"value": "done"}, invalid: {} },
  test: ({ value, constants }) => value === constants[0],
};
