import type { SignalEntry } from "../contract.ts";

export const failed: SignalEntry = {
  name: "failed", since: "0.2.0", by: "server", options: () => ({}), form: [], approval: {},
  guide: { line: "A turn this channel woke failed for good.", detail: "It has the last value of each field of the subject, except text and personal data. Only a rule on the event's type (`@type`) takes it; when none does, the author hears of the failure instead." },
  examples: { valid: {}, invalid: { retries: 3 } },
};
