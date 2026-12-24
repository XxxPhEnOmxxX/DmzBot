import { z } from "zod";

import type { NodeEntry } from "../contract.ts";

export const wait: NodeEntry = {
  name: "wait", since: "0.2.0", icon: "hourglass", options: () => ({ ms: z.number().int().min(0).max(600_000) }), form: [{ name: "ms", control: "duration" }],
  approval: { ms: "free" },
  guide: { line: "Gathers events of one subject into one notice.", detail: "Waits `ms` after the last event, up to 600000. Only a wake may follow, since a gathered notice holds several events. Silencing or closing the subject drops what was waiting." },
  examples: { valid: { ms: 4_000 }, invalid: { ms: -1 } },
  links: { takes: ["followed"], gives: () => "gathered" },
  run: (node) => ({ move: "pause", ms: node.ms as number }),
};
