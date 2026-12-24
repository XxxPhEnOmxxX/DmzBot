import { z } from "zod";

import type { SignalEntry } from "../contract.ts";

/** As long as a question stays among what waits for a person (shared/today.ts). */
const MOST_MINUTES = 7 * 24 * 60;

export const unanswered: SignalEntry = {
  name: "unanswered", since: "0.2.0", by: "server", confirms: true,
  options: () => ({ afterMinutes: z.number().int().min(5).max(MOST_MINUTES) }), form: [{ name: "afterMinutes", control: "number" }],
  approval: { afterMinutes: (before, after) => ((after as number) < (before as number) ? [{ case: "loosen" }] : []) },
  guide: { line: "Nobody answered a question the bot asked.", detail: "`afterMinutes` is how long to wait, from 5 to 10080: ask the person, there is no default. The question is then withdrawn. It has the last value of each field of the subject, except text and personal data, and only a rule on the event's type (`@type`) takes it. Approvals and sign-ins stay open." },
  examples: { valid: { afterMinutes: 1_440 }, invalid: {} },
};
