import { z } from "zod";

import type { FlowScalar } from "../../../../shared/event-channel.ts";
import type { NodeEntry, NodeProblem } from "../contract.ts";
import { pathFor } from "../reading.ts";
import { fieldName, findEntry } from "../schema.ts";

const conversation = z.enum(["per-subject", "per-event"]);
export const DEFAULT_IDLE_HOURS = 168;
/** The most notices one subject gets in 24 hours, so one caught in a loop does not take the whole channel's day. */
export const DEFAULT_PER_SUBJECT = 50;
/** The most events from inside one subject takes in 24 hours: what ends a loop of bots that wake each other. */
export const DEFAULT_INSIDE_PER_SUBJECT = 10;
/** A subject that closes by itself sooner also forgets sooner that it was silenced. */
const hours = (value: unknown): number => (value === "never" ? Infinity : value as number);
/** What a subject may be about. What a contact or a group says is read by fewer people than an item (ADR 0034). */
const about = z.enum(["item", "contact", "group"]);
const memory = z.enum(["continuous", "disposable"]);
const onBusy = z.enum(["answer", "wait"]);
export const LABEL_MAX = 40;
const ORDER_KINDS = ["date", "number"];

export const subject: NodeEntry = {
  name: "subject", since: "0.2.0", icon: "message-square",
  options: () => ({
    key: z.array(fieldName).min(1).max(5), order: fieldName.optional(), keep: z.array(fieldName).min(1).max(20).optional(),
    conversation: conversation.optional(), idleHours: z.union([z.number().int().min(1).max(8_760), z.literal("never")]).optional(),
    perDay: z.number().int().min(1).max(10_000).optional(), internalPerDay: z.number().int().min(1).max(100).optional(),
    memory: memory.optional(), about: about.optional(), label: z.string().max(LABEL_MAX).regex(/^\P{Cc}*\S\P{Cc}*$/u).optional(), onBusy: onBusy.optional(),
  }),
  form: [
    { name: "key", control: "fields" }, { name: "order", control: "field", optional: true }, { name: "keep", control: "fields", optional: true },
    { name: "conversation", control: "choice", choices: conversation.options, optional: true }, { name: "idleHours", control: "hours", optional: true },
    { name: "perDay", control: "number", optional: true }, { name: "internalPerDay", control: "number", optional: true },
    { name: "memory", control: "choice", choices: memory.options, optional: true }, { name: "about", control: "choice", choices: about.options, optional: true },
    { name: "label", control: "text", optional: true }, { name: "onBusy", control: "choice", choices: onBusy.options, optional: true },
  ],
  approval: {
    key: "guard", order: (before, _after, use) => (before !== undefined && use.guards ? [{ case: "loosen" }] : []), keep: "free", conversation: "free",
    idleHours: (before = DEFAULT_IDLE_HOURS, after = DEFAULT_IDLE_HOURS, use) => (use.silences && hours(after) < hours(before) ? [{ case: "loosen" }] : []),
    // What decides is the limit at the bot woken, which another step may set too (subject-limit.ts).
    perDay: "free",
    internalPerDay: (before = DEFAULT_INSIDE_PER_SUBJECT, after = DEFAULT_INSIDE_PER_SUBJECT) => ((after as number) > (before as number) ? [{ case: "loosen" }] : []),
    memory: "free", label: "free", onBusy: "free",
    // Whoever uses the bot reads its items, and only its operators read a contact or a group.
    about: (before = "item", after = "item") => (before !== "item" && after === "item" ? [{ case: "loosen" }] : []),
  },
  guide: { line: "What an event is about, so the next one about it goes to the same conversation.", detail: "`key` names the fields that tell subjects apart. `keep` lists fields remembered for the changed operator. `order` is a date or number that tells a late event. `conversation` is per-subject unless it says per-event. A subject closes after `idleHours` without events (168 when left out, or \"never\") and gets at most `perDay` notices in 24 hours (50 when left out). What the bot notes about a subject is kept for when it comes back; `memory` \"disposable\" starts empty each time. `about` is item unless it says contact or group, for a person or a group outside. `label` names the kind of subject in up to 40 letters, and never comes from an event. `onBusy` is answer unless it says wait, for one that takes its turn. A flow without this node opens a conversation for each event." },
  examples: { valid: { key: ["order"], idleHours: "never" }, invalid: { key: [] } },
  links: { takes: ["body", "item", "event"], gives: () => "followed", keeps: (node) => (node.keep as string[] | undefined) ?? [] },
  subjectKey: (node) => node.key as string[],
  reads: (node) => [...node.key as string[], ...(node.order === undefined ? [] : [node.order as string])].map((name) => ({ name, for: "subject" })),
  run(node, view) {
    const key: FlowScalar[] = [];
    for (const name of node.key as string[]) {
      const reading = view.reading(name);
      if (reading.is !== "value") return { move: "unexpected", field: name };
      key.push(reading.value);
    }
    const order = node.order === undefined ? null : view.reading(node.order as string);
    if (order?.is === "missing" || order?.is === "mismatch") return { move: "unexpected", field: node.order as string };
    return { move: "follow", key, order: order?.is === "value" ? order.value : null, keep: (node.keep as string[] | undefined) ?? [] };
  },
  check(node, { lists, fields, types }) {
    const problems: NodeProblem[] = [];
    for (const name of node.key as string[]) {
      const field = fields.get(name);
      for (const type of field ? types ?? [null] : []) {
        if (pathFor(field!.path, type) === undefined) problems.push({ code: "key-not-in-type", option: "key", name: type ?? "*", message: `"${name}" has no place in "${type ?? "*"}", so its events would have no subject.` });
      }
    }
    for (const name of (node.keep as string[] | undefined) ?? []) {
      const field = fields.get(name);
      if (field && (field.personal || !findEntry(lists, "kinds", field.kind)?.keepable)) problems.push({ code: "field-not-allowed", option: "keep", name, message: `"${name}" holds text or personal data, which is never kept.` });
    }
    const order = fields.get(node.order as string);
    if (order && !ORDER_KINDS.includes(order.kind)) problems.push({ code: "field-not-allowed", option: "order", name: node.order as string, message: `"${node.order as string}" must be a date or a number to tell which event is newer.` });
    return problems;
  },
};
