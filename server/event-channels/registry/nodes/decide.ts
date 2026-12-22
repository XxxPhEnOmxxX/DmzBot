import { z } from "zod";

import type { NodeEntry, NodeProblem, Options } from "../contract.ts";
import { readValue } from "../reading.ts";
import { fieldName, findEntry, oneOf } from "../schema.ts";

interface Case { port: string; when: (Options & { field: string; is: string })[] }
const casesOf = (node: Options) => node.cases as Case[];

export const decide: NodeEntry = {
  name: "decide", since: "0.2.0",
  options: (lists) => ({
    cases: z.array(z.strictObject({
      port: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "A name: lower-case letters, digits or -."),
      when: z.array(oneOf(lists, "operators", "is", { field: fieldName })).min(1).max(10),
    })).min(1).max(20).refine((cases) => new Set(cases.map((one) => one.port)).size === cases.length, "Two cases have the same port."),
  }),
  form: [{ name: "cases", control: "cases" }],
  guide: { line: "Picks a way out by rules, in order.", detail: "Each case has a `port` and the rules in `when`, which must all hold: `field`, `is` (an operator) and its `value`. The first case that holds wins. An event no case takes, or whose port is not linked, is ignored and counted." },
  examples: { valid: { cases: [{ port: "done", when: [{ field: "status", is: "equals", value: "closed" }] }] }, invalid: { cases: [{ port: "done", when: [] }] } },
  links: {
    takes: ["body", "item", "event", "followed"], gives: (stage) => (stage === "followed" ? "followed" : "event"),
    ports: (node) => casesOf(node).map((one) => one.port),
  },
  check(node, { lists, fields, kept }) {
    const problems: NodeProblem[] = [];
    casesOf(node).forEach((one, at) => one.when.forEach((rule, index) => {
      const option = `cases.${at}.when.${index}`, field = fields.get(rule.field), operator = findEntry(lists, "operators", rule.is)!;
      if (!field) { problems.push({ code: "unknown-field", option, name: rule.field, message: `The source names no field "${rule.field}".` }); return; }
      if (operator.kinds && !operator.kinds.includes(field.kind)) { problems.push({ code: "field-not-allowed", option, name: rule.field, message: `"${rule.is}" reads ${operator.kinds.join(" or ")}, and "${rule.field}" is ${field.kind}.` }); return; }
      if (operator.needsKept && !kept.has(rule.field)) problems.push({ code: "not-kept", option, name: rule.field, message: `"${rule.is}" needs "${rule.field}" in the \`keep\` of a subject before it.` });
      for (const constant of operator.constants?.(rule) ?? []) {
        if (readValue(lists, field, constant).is !== "value") problems.push({ code: "bad-value", option, name: String(constant), message: `"${rule.field}" is never "${String(constant)}".` });
      }
    }));
    return problems;
  },
};
