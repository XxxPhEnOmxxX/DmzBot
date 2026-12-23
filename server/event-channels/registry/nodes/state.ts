import { z } from "zod";

import type { NodeEntry } from "../contract.ts";

const set = z.enum(["noted", "silenced", "open", "closed"]);

export const state: NodeEntry = {
  name: "state", since: "0.2.0", icon: "circle-dot", options: () => ({ set }), form: [{ name: "set", control: "choice", choices: set.options }],
  approval: { set: "guard" },
  guide: { line: "Changes the subject and wakes nobody.", detail: "noted only updates what is kept, silenced stops notices until open, open lets them through again, closed ends the subject and its conversation." },
  examples: { valid: { set: "silenced" }, invalid: { set: "paused" } },
  links: { takes: ["followed"], gives: () => null, protects: (node) => (node.set === "silenced" || node.set === "closed" ? node.set : null) },
  run: (node) => ({ move: "set", set: node.set as z.infer<typeof set> }),
};
