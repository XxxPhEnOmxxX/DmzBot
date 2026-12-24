import type { SignalEntry } from "../contract.ts";

export const bot: SignalEntry = {
  name: "bot", since: "0.2.0", by: "bot", confirms: true, options: () => ({}), form: [], approval: {},
  guide: { line: "The bot this channel woke returns it, about the same subject.", detail: "It gives the fields whose `path` has this type, by the name written there, such as {\"hand_over\": \"team\"}. At most one of them is text, up to 500 characters. The bot is told the types and fields with the channel's instructions." },
  examples: { valid: {}, invalid: { to: "someone" } },
};
