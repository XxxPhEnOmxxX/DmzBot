import { z } from "zod";

import type { ChangeUse, EventView, NodeEntry, NodeProblem, Options, RuleCheck } from "../contract.ts";
import { readValue, TYPE_PLACE } from "../reading.ts";
import { fieldName, findEntry, oneOf } from "../schema.ts";

type Rule = Options & { field: string; is: string };
interface Case { port: string; when: Rule[] }
const casesOf = (node: Options) => node.cases as Case[];

/** The ways out to silencing or closing that take fewer events than they did: gone, edited, or behind a case that was not
 * before them. A case blamed once is not blamed again for the ways after it. */
function weakened(before: readonly Case[], after: readonly Case[], use: ChangeUse): string[] {
  const same = (one: Case, other: Case) => one.when.length === other.when.length && one.when.every((rule, at) => {
    const now = other.when[at]!;
    return rule.field === now.field && rule.is === now.is && !use.nested("operators", rule, now, true).length;
  });
  const blamed = new Set<Case>();
  return before.flatMap((old, at) => {
    if (!use.guardedPorts.has(old.port)) return [];
    const place = after.findIndex((one) => one.port === old.port);
    if (place < 0) return [old.port];
    const ahead = after.slice(0, place).filter((one) => !blamed.has(one) && !before.slice(0, at).some((earlier) => same(earlier, one)));
    const edited = !same(old, after[place]!);
    for (const one of ahead) blamed.add(one);
    if (edited) blamed.add(after[place]!);
    return edited || ahead.length ? [old.port] : [];
  });
}

const constantsOf = (rule: Rule, view: EventView) => (findEntry(view.lists, "operators", rule.is)!.constants?.(rule) ?? [])
  .flatMap((one) => { const read = readValue(view.lists, view.field(rule.field), one); return read.is === "value" ? [read.value] : []; });
/** It holds for the event's own type by its name, and not for being none of some others. */
const namesOwn = ({ when }: Case, view: EventView): boolean => view.own !== undefined
  && when.some((rule) => view.field(rule.field).path["*"] === TYPE_PLACE && constantsOf(rule, view).includes(view.own!));

export const decide: NodeEntry = {
  name: "decide", since: "0.2.0", icon: "signpost",
  options: (lists) => ({
    cases: z.array(z.strictObject({
      port: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "A name: lower-case letters, digits or -."),
      when: z.array(oneOf(lists, "operators", "is", { field: fieldName })).min(1).max(10),
    })).min(1).max(20).refine((cases) => new Set(cases.map((one) => one.port)).size === cases.length, "Two cases have the same port."),
  }),
  form: [{ name: "cases", control: "cases" }],
  approval: { cases: (before, after, use) => weakened((before as Case[] | undefined) ?? [], after as Case[], use).map((name) => ({ case: "loosen", name })) },
  guide: { line: "Picks a way out by rules, in order.", detail: "Each case has a `port` and the rules in `when`, which must all hold: `field`, `is` (an operator) and its `value`. The first case that holds wins. An event no case takes, or whose port is not linked, is ignored and counted." },
  examples: { valid: { cases: [{ port: "done", when: [{ field: "status", is: "equals", value: "closed" }] }] }, invalid: { cases: [{ port: "done", when: [] }] } },
  links: {
    takes: ["body", "item", "event", "followed"], gives: (stage) => (stage === "followed" ? "followed" : "event"),
    ways: { each: "cases", name: "port" },
  },
  reads: (node) => casesOf(node).flatMap(({ port, when }) => when.map(({ field }) => ({ name: field, for: "rule" as const, port }))),
  run(node, view) {
    const checks: RuleCheck[] = [], cases = casesOf(node), own = cases.filter((one) => namesOwn(one, view));
    for (const { port, when } of own.length ? own : cases) {
      let fits = true;
      for (const rule of when) {
        const operator = findEntry(view.lists, "operators", rule.is)!, reading = view.reading(rule.field);
        if ((reading.is === "missing" || reading.is === "mismatch") && !operator.takesMissing) return { move: "unexpected", field: rule.field, checks };
        const readable = reading.is === "value" || reading.is === "null" || reading.is === "missing";
        const constants = constantsOf(rule, view);
        fits = readable && operator.test({ field: rule.field, value: reading.is === "value" ? reading.value : reading.is === "null" ? null : undefined, constants, options: rule, memory: view.memory(operator.name) });
        checks.push({ port, field: rule.field, is: rule.is, held: fits });
        if (!fits) break;
      }
      if (fits) return { move: "go", port, ...(own.length ? { names: true } : {}), checks };
    }
    return { move: "no-case", checks };
  },
  check(node, { lists, fields, kept, stages }) {
    const problems: NodeProblem[] = [];
    casesOf(node).forEach((one, at) => one.when.forEach((rule, index) => {
      const option = `cases.${at}.when.${index}`, field = fields.get(rule.field), operator = findEntry(lists, "operators", rule.is)!;
      if (!field) { problems.push({ code: "unknown-field", option, name: rule.field, message: `The source names no field "${rule.field}".` }); return; }
      if (operator.kinds && !operator.kinds.includes(field.kind)) { problems.push({ code: "field-not-allowed", option, name: rule.field, message: `"${rule.is}" reads ${operator.kinds.join(" or ")}, and "${rule.field}" is ${field.kind}.` }); return; }
      if (operator.needsKept && !kept.has(rule.field)) problems.push({ code: "not-kept", option, name: rule.field, message: `"${rule.is}" needs "${rule.field}" in the \`keep\` of a subject before it.` });
      else if (operator.memory && !operator.needsKept && [...stages].some((stage) => stage !== "followed")) problems.push({ code: "needs-subject", option, name: rule.field, message: `"${rule.is}" remembers a subject: put a subject node before it.` });
      for (const constant of operator.constants?.(rule) ?? []) {
        if (readValue(lists, field, constant).is !== "value") problems.push({ code: "bad-value", option, name: String(constant), message: `"${rule.field}" is never "${String(constant)}".` });
      }
    }));
    return problems;
  },
};
