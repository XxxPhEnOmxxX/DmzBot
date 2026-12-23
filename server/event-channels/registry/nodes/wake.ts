import { z } from "zod";

import type { NodeEntry, NodeProblem } from "../contract.ts";
import { readValue } from "../reading.ts";
import { fieldName, nameOf, slotName } from "../schema.ts";

export const DEFAULT_PER_MINUTE = 20;
export const DEFAULT_DISTRIBUTE = "least-busy";
/** While every bot of a group is busy: when the author hears of it, and how many subjects may wait. */
export const DEFAULT_TELL_AFTER_MINUTES = 10;
export const DEFAULT_MAX_WAITING = 100;

type Destination = { value?: string | number | boolean; slot: string };

/** A number that protects less the higher it is. */
const looser = (standard: number) => (before: unknown = standard, after: unknown = standard) => ((after as number) > (before as number) ? [{ case: "loosen" as const }] : []);

export const wake: NodeEntry = {
  name: "wake", since: "0.2.0", icon: "bell",
  options: (lists) => ({
    by: fieldName.optional(),
    to: z.array(z.strictObject({ value: z.union([z.string().min(1).max(200), z.number(), z.boolean()]).optional(), slot: slotName })).min(1).max(100),
    fields: z.array(fieldName).max(40), needs: z.array(z.string().regex(/^[a-z]+:[\w.-]{1,100}$/)).max(40).optional(),
    instructions: z.string().trim().min(1).max(20_000), perMinute: z.number().int().min(1).max(120).optional(), distribute: nameOf(lists, "distribute").optional(),
    tellAfterMinutes: z.number().int().min(1).max(1_440).optional(), maxWaiting: z.number().int().min(1).max(1_000).optional(),
  }),
  form: [
    { name: "by", control: "field", optional: true }, { name: "to", control: "destinations" }, { name: "fields", control: "fields" }, { name: "needs", control: "texts", optional: true },
    { name: "instructions", control: "long-text" }, { name: "perMinute", control: "number", optional: true }, { name: "distribute", control: "entry", list: "distribute", writes: "name", optional: true },
    { name: "tellAfterMinutes", control: "number", optional: true }, { name: "maxWaiting", control: "number", optional: true },
  ],
  approval: {
    by: "destination", needs: "free", instructions: "free", distribute: "free",
    to: (before, after) => (after as Destination[]).filter((one) => !((before as Destination[] | undefined) ?? []).some((old) => old.value === one.value && old.slot === one.slot))
      .map(({ value, slot }) => ({ case: "destination", name: String(value ?? slot) })),
    fields: (before, after, use) => (after as string[]).filter((name) => !(before as string[] | undefined)?.includes(name) && use.sensitive(name)).map((name) => ({ case: "personal", name })),
    perMinute: looser(DEFAULT_PER_MINUTE), tellAfterMinutes: looser(DEFAULT_TELL_AFTER_MINUTES), maxWaiting: looser(DEFAULT_MAX_WAITING),
  },
  guide: { line: "Sends a notice to a bot.", detail: "`to` lists slots; which bot or group fills a slot is set outside the flow. With several, `by` names the field whose value picks one, and a value not listed wakes nobody. With one, leave `by` and `value` out. `fields` are what the bot gets, `instructions` what it is told, `needs` the tools it must already have, such as mcp:orders. `perMinute` is 20 when left out. While every bot of a group is busy, up to `maxWaiting` subjects wait, 100 when left out, and the author hears of it after `tellAfterMinutes`, 10 when left out." },
  examples: { valid: { to: [{ slot: "team" }], fields: ["order"], instructions: "Read the order." }, invalid: { to: [], fields: ["order"], instructions: "Read the order." } },
  links: { takes: ["body", "item", "event", "followed", "gathered"], gives: () => null, wakes: true },
  reads: (node) => [...(node.by === undefined ? [] : [{ name: node.by as string, for: "destination" as const }]), ...(node.fields as string[]).map((name) => ({ name, for: "notice" as const }))],
  run(node, view) {
    const to = node.to as Destination[], fields = node.fields as string[], by = node.by as string | undefined;
    if (by === undefined) return { move: "wake", slot: to[0]!.slot, fields };
    const reading = view.reading(by);
    if (reading.is === "missing" || reading.is === "mismatch") return { move: "unexpected", field: by };
    const found = reading.is === "value" && to.find(({ value }) => { const one = readValue(view.lists, view.field(by), value); return one.is === "value" && one.value === reading.value; });
    return found ? { move: "wake", slot: found.slot, fields } : { move: "no-destination", field: by };
  },
  check(node, { lists, fields }) {
    const to = node.to as Destination[], problems: NodeProblem[] = [];
    const wrong = (message: string, name?: string) => problems.push({ code: "destinations", option: "to", ...(name === undefined ? {} : { name }), message });
    if (node.by === undefined) {
      if (to.length > 1 || to[0]!.value !== undefined) wrong("Without `by` there is one destination, with no value.");
      return problems;
    }
    const field = fields.get(node.by as string), seen = new Set<unknown>();
    for (const { value } of to) {
      if (value === undefined) { wrong("With `by`, every destination says which value it is for."); continue; }
      const reading = field && readValue(lists, field, value);
      if (reading?.is === "value") {
        if (seen.has(reading.value)) wrong(`Two destinations are for "${String(value)}".`, String(value));
        seen.add(reading.value);
      } else if (reading) problems.push({ code: "bad-value", option: "to", name: String(value), message: `"${node.by as string}" is never "${String(value)}".` });
    }
    return problems;
  },
};
