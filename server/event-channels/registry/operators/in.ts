import type { OperatorEntry } from "../contract.ts";
import { manyValues } from "./values.ts";

export const isIn: OperatorEntry = {
  name: "in", since: "0.2.0", kinds: null,
  ...manyValues,
  guide: { line: "The field is one of these values.", detail: "`value` lists up to 100 values, each read as the field is." },
  examples: { valid: {"value": ["done", "lost"]}, invalid: {"value": []} },
  test: ({ value, constants }) => constants.includes(value!),
};
