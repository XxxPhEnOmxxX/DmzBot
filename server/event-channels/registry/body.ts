import type { BodyEntry } from "./contract.ts";

const none = { options: () => ({}), form: [], approval: {} };

export const body: readonly BodyEntry[] = [
  {
    ...none, name: "json", since: "0.2.0", guide: { line: "The body is JSON.", detail: "The default. The body must be one JSON object or list." },
    examples: { valid: {}, invalid: { charset: "utf-8" } },
    parse(text) { try { return { value: JSON.parse(text) as unknown }; } catch { return null; } },
    samples: { takes: [["{\"a\":[1]}", { a: [1] }]], refuses: ["", "a=1", "{"] },
  },
  {
    ...none, name: "form", since: "0.2.0", guide: { line: "The body is a web form.", detail: "application/x-www-form-urlencoded. Every value comes as text, and a name sent twice becomes a list." },
    examples: { valid: {}, invalid: { charset: "utf-8" } },
    parse(text) {
      const params = new URLSearchParams(text), names = [...new Set(params.keys())];
      return names.length ? { value: Object.fromEntries(names.map((name) => { const all = params.getAll(name); return [name, all.length > 1 ? all : all[0]]; })) } : null;
    },
    samples: { takes: [["a=1&b=", { a: "1", b: "" }]], refuses: [""] },
  },
];
