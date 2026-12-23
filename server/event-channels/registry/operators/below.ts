import type { OperatorEntry } from "../contract.ts";
import { oneValue } from "./values.ts";

export const below: OperatorEntry = {
  name: "below", since: "0.2.0", kinds: ["number", "date"],
  ...oneValue,
  guide: { line: "The number is smaller, or the date earlier.", detail: "Strict: equal is not below. `value` is one value of the flow, never another field or now." },
  examples: { valid: {"value": 10}, invalid: {} },
  test: ({ value, constants }) => value !== null && value! < constants[0]!,
};
