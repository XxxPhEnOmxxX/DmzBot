import type { FlowScalar } from "../../../../shared/event-channel.ts";
import type { OperatorEntry } from "../contract.ts";

/** The last value of each field in the subject's `keep`, which takes no text and no personal data. */
type Kept = Record<string, FlowScalar | null>;

export const changed: OperatorEntry = {
  name: "changed", since: "0.2.0", kinds: null, needsKept: true,
  options: () => ({}), form: [], approval: {},
  guide: { line: "The field is not what it was in the last event.", detail: "Only for a field in the subject's `keep`. False for the first event of a subject." },
  examples: { valid: {}, invalid: {"from": "open"} },
  memory: {
    update(before, { fields, kept }) {
      const last = (before ?? {}) as Kept;
      return Object.fromEntries(kept.flatMap((name): [string, FlowScalar | null][] => {
        const reading = fields[name]!;
        if (reading.is === "value") return [[name, reading.value]];
        if (reading.is === "null") return [[name, null]];
        return Object.hasOwn(last, name) ? [[name, last[name]!]] : [];
      }));
    },
  },
  test: ({ field, value, memory }) => { const last = (memory.before ?? {}) as Kept; return Object.hasOwn(last, field) && last[field] !== value; },
};
