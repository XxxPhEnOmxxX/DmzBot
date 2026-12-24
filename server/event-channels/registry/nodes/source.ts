import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import type { ApprovalHit, ChangeUse, ChannelLists, NamedField, NodeEntry, NodeProblem, Options } from "../contract.ts";
import { insidePath, pathFor, readValue, TYPE_PLACE } from "../reading.ts";
import { fieldName, fieldPath, findEntry, nameOf, oneOf, valuePath } from "../schema.ts";

type EventPlace = { type?: string; types?: string[]; id: string[] | Record<string, string[]> };
const MAX_INSIDE_TYPES = 10;
const typeName = z.string().min(1).max(120);
/** Short and plain, since a bot writes it. */
const insideName = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/, "A name: lower-case letters, digits, _ or -.");
const insideOf = (node: Options) => Object.entries((node.internal ?? {}) as Record<string, Options>);
const madeBy = (lists: ChannelLists, options: Options) => findEntry(lists, "signals", options.kind)?.by;

/** Whether a bot gives this field now, with a type it already returned, and did not before: it can do more by it. */
const gained = (before: NamedField | undefined, after: NamedField, use: ChangeUse): boolean => use.inside.some((type) => {
  const at = insidePath(after.path, type);
  return at !== undefined && at !== TYPE_PLACE && (!before || insidePath(before.path, type) === undefined);
});
/** What a bot can do by a field that is new to it, whatever reads it today. */
const gainedHits = (name: string, use: ChangeUse): ApprovalHit[] => [{ case: "loosen", name }, ...(use.noticed(name) && use.sensitive(name) ? [{ case: "personal", name } as const] : [])];

/** A field keeps its approval only while each event type both revisions take gives it the same value. */
function fieldHits(name: string, before: NamedField, after: NamedField, use: ChangeUse): ApprovalHit[] {
  const moved = before.kind !== after.kind || !isDeepStrictEqual(before.read, after.read) || use.types.some((type) => pathFor(before.path, type) !== pathFor(after.path, type))
    || use.inside.some((type) => { const at = insidePath(before.path, type); return at !== undefined && at !== insidePath(after.path, type); });
  const touched = use.readingOf(name), cases = new Set(moved ? touched : []);
  const guards = touched.includes("loosen");
  if (guards && Boolean(before.optional) !== Boolean(after.optional)) cases.add("loosen");
  if (before.kind === after.kind) for (const one of use.nested("kinds", before, after, guards)) cases.add(one);
  const mark = ({ kind, personal }: NamedField) => `${Boolean(personal)} ${Boolean(findEntry(use.lists, "kinds", kind)?.keepable)}`;
  if (use.noticed(name) && (mark(before) !== mark(after) || (moved && use.sensitive(name)))) cases.add("personal");
  return [...cases].map((one) => ({ case: one, name }));
}

/** What a bot may give with one type: plain names, each for one field, and a single text. */
function givenProblems(type: string, fields: ReadonlyMap<string, NamedField>, lists: ChannelLists): NodeProblem[] {
  const taken = new Set<string>();
  let text = false;
  return [...fields].flatMap(([name, { kind, path }]): NodeProblem[] => {
    if (!Object.hasOwn(path, type)) return [];
    const at = path[type]!, refuse = (message: string): NodeProblem[] => [{ code: "field-not-allowed", option: `fields.${name}.path`, name, message }];
    if (at === TYPE_PLACE) return [];
    if (at.startsWith("@") || at.includes(".")) return refuse(`In "${type}" a field's place is the name the bot gives it by, without dots.`);
    if (taken.has(at)) return refuse(`In "${type}" two fields have the name "${at}".`);
    taken.add(at);
    if (findEntry(lists, "kinds", kind)?.keepable !== false) return [];
    if (text) return refuse(`"${type}" takes one text, and "${name}" is another.`);
    text = true;
    return [];
  });
}

/** A field that is the type of the event is so for every type, and lists all it can be, so no event comes as one the rules
 * never heard of. */
function typeProblems(name: string, field: NamedField, types: readonly string[], lists: ChannelLists): NodeProblem[] {
  const places = Object.values(field.path), option = `fields.${name}`, constants = findEntry(lists, "kinds", field.kind)?.constants?.(field);
  if (!places.includes(TYPE_PLACE)) return [];
  if (places.length > 1 || field.path["*"] !== TYPE_PLACE) return [{ code: "field-not-allowed", option: `${option}.path`, name, message: `"${name}" is the type of the event in all of them: its path is {"*": "${TYPE_PLACE}"} and nothing else.` }];
  if (!constants) return [{ code: "field-not-allowed", option, name, message: `"${name}" is the type of the event, so it is a choice that lists them.` }];
  const known = new Map(types.map((type) => [type, readValue(lists, field, type)])), can = [...known.values()].flatMap((one) => (one.is === "value" ? [one.value] : []));
  return [
    ...[...known].filter(([, { is }]) => is !== "value").map(([type]): NodeProblem => ({ code: "key-not-in-type", option, name: type, message: `"${name}" does not list "${type}".` })),
    ...constants.filter((value) => !can.includes(value as string)).map((value): NodeProblem => ({ code: "unknown-event-type", option, name: String(value), message: `"${String(value)}" is not one of the event types this flow takes.` })),
  ];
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
      path: z.record(typeName, fieldPath).refine((path) => Object.keys(path).length > 0, "Say where the field is."),
      read: z.array(nameOf(lists, "read")).min(1).max(5).optional(), personal: z.boolean().optional(), optional: z.boolean().optional(),
    })).refine((fields) => Object.keys(fields).length > 0 && Object.keys(fields).length <= 60, "Name from 1 to 60 fields."),
    internal: z.record(insideName, oneOf(lists, "signals")).refine((types) => Object.keys(types).length > 0 && Object.keys(types).length <= MAX_INSIDE_TYPES, `Name from 1 to ${MAX_INSIDE_TYPES} events.`).optional(),
  }),
  form: [
    { name: "mode", control: "entry", list: "sources", writes: "beside" }, { name: "event.type", control: "path", optional: true }, { name: "event.types", control: "texts", optional: true },
    { name: "event.id", control: "paths" }, { name: "event.at", control: "path", optional: true }, { name: "fields", control: "named-fields" },
    { name: "internal", control: "named-entries", list: "signals", optional: true },
  ],
  approval: {
    mode: "connect", "event.type": "guard", "event.id": "free", "event.at": "free",
    "event.types": (before, after, use) => (use.guards ? ((before as string[] | undefined) ?? []).filter((type) => !(after as string[] | undefined)?.includes(type)).map((name) => ({ case: "loosen", name })) : []),
    fields: (before, after, use) => {
      const old = (before ?? {}) as Record<string, NamedField>;
      return Object.entries(after as Record<string, NamedField>).flatMap(([name, field]) => {
        const was = Object.hasOwn(old, name) ? old[name] : undefined, hits = was ? fieldHits(name, was, field, use) : [];
        return gained(was, field, use) ? [...gainedHits(name, use), ...hits].filter((hit, at, all) => all.findIndex((one) => one.case === hit.case) === at) : hits;
      });
    },
    internal: (before, after, use) => {
      const old = (before ?? {}) as Record<string, Options>, now = (after ?? {}) as Record<string, Options>;
      const same = (type: string) => Object.hasOwn(old, type) && Object.hasOwn(now, type) && old[type]!.kind === now[type]!.kind;
      return [
        // One that no longer comes may have closed or silenced a subject.
        ...(use.guards ? Object.keys(old).filter((type) => !same(type)) : []).map((name): ApprovalHit => ({ case: "loosen", name })),
        ...Object.entries(now).flatMap(([name, options]): ApprovalHit[] => (same(name)
          ? use.nested("signals", old[name], options, false).map((one) => ({ case: one, name }))
          : findEntry(use.lists, "signals", options.kind)?.confirms && !(use.guards && Object.hasOwn(old, name)) ? [{ case: "loosen", name }] : [])),
      ];
    },
  },
  guide: { line: "Where events come from, and where each field is in them.", detail: "One in a flow. `event` says where the type, the id and the time are. `fields` names each value once, with its `kind` and its `path` for each type (\"*\" for the rest); every other node uses the names. `personal` marks personal data, `optional` lets a field be missing, `read` cleans it. Paths are names joined by dots, @header.<name> for a header and @body.<path> for the whole body after a split." },
  examples: {
    valid: { mode: "webhook", auth: { kind: "path-secret" }, event: { id: ["id"] }, fields: { order: { kind: "id", path: { "*": "order.id" } } } },
    invalid: { mode: "webhook", auth: { kind: "path-secret" }, event: { id: ["id"] }, fields: {} },
  },
  links: {
    takes: [], gives: () => "body",
    start: { fields: (node) => node.fields as Record<string, NamedField>, types: (node) => (node.event as EventPlace).types ?? null, inside: (node) => (insideOf(node).length ? "internal" : null) },
  },
  check(node, { lists, fields, types }) {
    const { id } = node.event as EventPlace;
    const problems: NodeProblem[] = [], inside = insideOf(node), made = new Set<unknown>();
    const checkTypes = (paths: object, option: string, more: readonly string[] = []) => {
      for (const type of Object.keys(paths)) if (type !== "*" && !types?.includes(type) && !more.includes(type)) problems.push({ code: "unknown-event-type", option, name: type, message: `"${type}" is not one of the event types this flow takes.` });
    };
    if (!Array.isArray(id)) {
      checkTypes(id, "event.id");
      for (const type of types ?? ["*"]) if (!Object.hasOwn(id, type) && !Object.hasOwn(id, "*")) problems.push({ code: "key-not-in-type", option: "event.id", name: type, message: `Say where the id is in "${type}".` });
    }
    for (const [type, options] of inside) {
      if (types?.includes(type)) problems.push({ code: "type-taken", option: "internal", name: type, message: `"${type}" is already a type from outside: give the one from inside another name.` });
      if (madeBy(lists, options) !== "server") { problems.push(...givenProblems(type, fields, lists)); continue; }
      if (made.has(options.kind)) problems.push({ code: "signal-repeated", option: "internal", name: type, message: `A flow takes "${String(options.kind)}" under one name.` });
      made.add(options.kind);
      for (const [name, { path }] of fields) if (Object.hasOwn(path, type)) problems.push({ code: "field-not-allowed", option: `fields.${name}.path`, name, message: `"${type}" is made by DmzBot, with the fields of the subject's last event: it has no places.` });
    }
    for (const [name, field] of fields) {
      problems.push(...typeProblems(name, field, [...types ?? [], ...inside.map(([type]) => type)], lists));
      checkTypes(field.path, `fields.${name}.path`, inside.map(([type]) => type));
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
