import type { ChannelEntry } from "./contract.ts";

const none = { options: () => ({}), form: [], approval: {}, examples: { valid: {}, invalid: { weight: 2 } } };

export const distribute: readonly ChannelEntry[] = [
  { ...none, name: "least-busy", since: "0.2.0", guide: { line: "The free bot with the fewest open subjects.", detail: "The default when a destination is several bots. A tie goes to the one that has waited longest." } },
  { ...none, name: "round-robin", since: "0.2.0", guide: { line: "Each bot in turn.", detail: "A new subject goes to the bot that has waited longest, among those that can start a turn now." } },
];
