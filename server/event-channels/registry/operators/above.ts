import type { OperatorEntry } from "../contract.ts";
import { oneValue } from "./values.ts";

export const above: OperatorEntry = {
  name: "above", since: "0.2.0", kinds: ["number", "date"],
  ...oneValue,
  guide: { line: "The number is greater, or the date later.", detail: "Strict: equal is not above. `value` is one value of the flow, never another field or now." },
  examples: { valid: {"value": 10}, invalid: {"value": [10]} },
  test: ({ value, constants }) => value !== null && value! > constants[0]!,
};
