import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import type { ApprovalHit, ChangeUse, NamedField, NodeEntry, NodeProblem } from "../contract.ts";
import { pathFor, readValue } from "../reading.ts";
import { fieldName, findEntry, nameOf, oneOf, valuePath } from "../schema.ts";

type EventPlace = { type?: string; types?: string[]; id: string[] | Record<string, string[]> };
const typeName = z.string().min(1).max(120);

/** A field keeps its approval only while each event type both revisions take gives it the same value. */
function fieldHits(name: string, before: NamedField, after: NamedField, use: ChangeUse): ApprovalHit[] {
  const moved = before.kind !== after.kind || !isDeepStrictEqual(before.read, after.read) || use.types.some((type) => pathFor(before.path, type) !== pathFor(after.path, type));
  const touched = use.readingOf(name), cases = new Set(moved ? touched : []);
  const guards = touched.includes("loosen");
  if (guards && Boolean(before.optional) !== Boolean(after.optional)) cases.add("loosen");
  if (before.kind === after.kind) for (const one of use.nested("kinds", before, after, guards)) cases.add(one);
  const mark = ({ kind, personal }: NamedField) => `${Boolean(personal)} ${Boolean(findEntry(use.lists, "kinds", kind)?.keepable)}`;
  if (use.noticed(name) && (mark(before) !== mark(after) || (moved && use.sensitive(name)))) cases.add("personal");
  return [...cases].map((one) => ({ case: one, name }));
}

export const source: NodeEntry = {
  name: "source", since: "0.2.0", icon: "antenna", variant: { key: "mode", list: "sources" },
  options: (lists) => ({
    mode: nameOf(lists, "sources"),
    event: z.strictObject({
      type: valuePath.optional(), types: z.array(typeName).min(1).max(50).optional(),
      id: z.union([z.array(valuePath).min(1).max(5), z.record(typeName, z.array(valuePath).min(1).max(5))]), at: valuePath.optional(),
    }).superRefine((event, ctx) => {
      if (Boolean(event.type) !== Boolean(event.types)) ctx.addIssue({ code: "custom", path: [event.type ? "type" : "types"], message: "`type` says where an event's type is and `types` which ones are taken: write both or neither." });
    }),
    fields: z.record(fieldName, oneOf(lists, "kinds", "kind", {
      path: z.record(typeName, valuePath).refine((path) => Object.keys(path).length > 0, "Say where the field is."),
      read: z.array(nameOf(lists, "read")).min(1).max(5).optional(), personal: z.boolean().optional(), optional: z.boolean().optional(),
    })).refine((fields) => Object.keys(fields).length > 0 && Object.keys(fields).length <= 60, "Name from 1 to 60 fields."),
  }),
  form: [
    { name: "mode", control: "entry", list: "sources", writes: "beside" }, { name: "event.type", control: "path", optional: true }, { name: "event.types", control: "texts", optional: true },
    { name: "event.id", control: "paths" }, { name: "event.at", control: "path", optional: true }, { name: "fields", control: "named-fields" },
  ],
  approval: {
    mode: "connect", "event.type": "guard", "event.id": "free", "event.at": "free",
    "event.types": (before, after, use) => (use.guards ? ((before as string[] | undefined) ?? []).filter((type) => !(after as string[] | undefined)?.includes(type)).map((name) => ({ case: "loosen", name })) : []),
    fields: (before, after, use) => Object.entries((before ?? {}) as Record<string, NamedField>).flatMap(([name, field]) => {
      const now = (after as Record<string, NamedField>)[name];
      return now ? fieldHits(name, field, now, use) : [];
    }),
  },
  guide: { line: "Where events come from, and where each field is in them.", detail: "One in a flow. `event` says where the type, the id and the time are. `fields` names each value once, with its `kind` and its `path` for each type (\"*\" for the rest); every other node uses the names. `personal` marks personal data, `optional` lets a field be missing, `read` cleans it. Paths are names joined by dots, @header.<name> for a header and @body.<path> for the whole body after a split." },
  examples: {
    valid: { mode: "webhook", auth: { kind: "path-secret" }, event: { id: ["id"] }, fields: { order: { kind: "id", path: { "*": "order.id" } } } },
    invalid: { mode: "webhook", auth: { kind: "path-secret" }, event: { id: ["id"] }, fields: {} },
  },
  links: {
    takes: [], gives: () => "body",
    start: { fields: (node) => node.fields as Record<string, NamedField>, types: (node) => (node.event as EventPlace).types ?? null },
  },
  check(node, { lists, fields, types }) {
    const { id } = node.event as EventPlace;
    const problems: NodeProblem[] = [];
    const checkTypes = (paths: object, option: string) => {
      for (const type of Object.keys(paths)) if (type !== "*" && !types?.includes(type)) problems.push({ code: "unknown-event-type", option, name: type, message: `"${type}" is not one of the event types this flow takes.` });
    };
    if (!Array.isArray(id)) {
      checkTypes(id, "event.id");
      for (const type of types ?? ["*"]) if (!Object.hasOwn(id, type) && !Object.hasOwn(id, "*")) problems.push({ code: "key-not-in-type", option: "event.id", name: type, message: `Say where the id is in "${type}".` });
    }
    for (const [name, field] of fields) {
      checkTypes(field.path, `fields.${name}.path`);
      for (const read of field.read ?? []) {
        const only = findEntry(lists, "read", read)?.kinds;
        if (only && !only.includes(field.kind)) problems.push({ code: "field-not-allowed", option: `fields.${name}.read`, name, message: `"${read}" is only for a field of kind ${only.join(" or ")}.` });
      }
      for (const constant of findEntry(lists, "kinds", field.kind)?.constants?.(field) ?? []) {
        const reading = readValue(lists, field, constant);
        if (reading.is !== "value" || reading.value !== constant) problems.push({ code: "bad-value", option: `fields.${name}`, name: String(constant), message: `"${String(constant)}" never comes out of this field's reading.` });
      }
    }
    return problems;
  },
};
