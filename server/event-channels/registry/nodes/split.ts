import type { NodeEntry } from "../contract.ts";
import { valueAt } from "../lookup.ts";
import { valuePath } from "../schema.ts";

export const split: NodeEntry = {
  name: "split", since: "0.2.0", icon: "list-tree", options: () => ({ items: valuePath }), form: [{ name: "items", control: "path" }],
  approval: { items: "guard" },
  guide: { line: "Makes one event of each item of a list in the body.", detail: "`items` is where the list is, or @body when the body is the list. Right after the source. Paths then start at the item." },
  examples: { valid: { items: "alerts" }, invalid: { items: "alerts[*]" } },
  links: { takes: ["body"], gives: () => "item" },
  itemsAt: (node) => node.items as string,
  unpack(node, body) {
    const path = node.items as string, found = path === "@body" ? body : valueAt(body, path.replace(/^@body\./, ""));
    return Array.isArray(found) ? found : null;
  },
};
