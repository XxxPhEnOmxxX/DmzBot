// What wakes a bot from a channel people talk through with nobody calling it (ADR 0035, ADR 0021): a word written in a
// group it follows, someone new there, or the channel itself falling.

export const TRIGGER_KINDS = ["word", "newcomer", "down"] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];
