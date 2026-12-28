// What the server keeps of the mandate (ADR 0021): each automation's, under its id, and the actions waiting for the
// responsible. Security invariant: no permission and no content is kept here, only what a person authorised or was asked.
import { z } from "zod";

import { mandateSchema } from "../../shared/mandate.ts";
import { writeFileAtomic } from "../atomic.ts";
import { assertKeptAside, readKeptFile } from "../unreadable-aside.ts";

/** `by`: who gave it. It counts only while they are still the automation's author. */
const givenSchema = z.object({ mandate: mandateSchema, by: z.string() });
export type Given = z.infer<typeof givenSchema>;

const pendingSchema = z.object({
  id: z.string(),
  botId: z.string(),
  threadId: z.string(),
  generation: z.string(),
  cls: z.string(),
  tool: z.string(),
  server: z.string().optional(),
  target: z.string().optional(),
  /** Which call it is (mandate-action.ts), never its arguments. */
  digest: z.string().optional(),
  /** The yes ran once. */
  used: z.boolean().optional(),
  /** The bot heard the answer: until then its run waits. */
  told: z.boolean().optional(),
  /** A public link waiting: the yes publishes the copy frozen under this request. */
  page: z.object({ pageId: z.string(), requestId: z.string() }).optional(),
  subject: z.object({ kind: z.enum(["routine", "webhook", "app", "channel", "messenger", "external-agent", "group", "link", "demand"]), id: z.string() }),
  /** Every demand it is for, when the server woke the bot for more than one; `subject` is the first. */
  demands: z.array(z.string()).optional(),
  responsible: z.string(),
  runId: z.string().optional(),
  /** Why it was outside: what a "no" answers. */
  reason: z.enum(["outside-mandate", "responsible-lacks", "bot-rule", "asks-first"]),
  state: z.enum(["waiting", "allowed", "refused", "expired"]),
  at: z.number(),
  /** Absent where it waits with no end. */
  expiresAt: z.number().optional(),
});
export type PendingAction = z.infer<typeof pendingSchema>;

/** Answered ones are kept this many, for the screen and for a gate that asks again. */
const KEPT = 1_000;

/** An unreadable file reads as empty, so nothing is authorised by it; `save` copies it aside before writing over it. */
function open<T>(file: string, schema: z.ZodType<T>, empty: T) {
  const read = readKeptFile(file, (data) => schema.safeParse(data).data, "nothing in it counts as authorised");
  let unreadable = read.state === "unreadable";
  return {
    saved: read.value ?? empty,
    /** Throws when `save` would; asked before memory changes. */
    check(): void { if (unreadable) assertKeptAside(file); },
    save(data: T): void {
      writeFileAtomic(file, JSON.stringify(data), { mode: 0o600 });
      unreadable = false;
    },
  };
}

export function createMandateFile(file: string) {
  const disk = open(file, z.object({ v: z.literal(1), mandates: z.record(z.string(), givenSchema) }), { v: 1, mandates: {} });
  const all = new Map(Object.entries(disk.saved.mandates));
  const save = () => disk.save({ v: 1, mandates: Object.fromEntries(all) });
  return {
    get: (id: string): Given | undefined => all.get(id),
    ids: (): string[] => [...all.keys()],
    set(id: string, given: Given): void { disk.check(); all.set(id, given); save(); },
    remove(id: string): void { if (all.delete(id)) save(); },
  };
}

export function createPendingFile(file: string) {
  const disk = open(file, z.object({ v: z.literal(1), pending: z.array(pendingSchema) }), { v: 1, pending: [] });
  let items = disk.saved.pending;
  const save = () => disk.save({ v: 1, pending: items });
  return {
    all: (): readonly PendingAction[] => items,
    get: (id: string): PendingAction | undefined => items.find((one) => one.id === id),
    add(pending: PendingAction): void {
      disk.check();
      const done = items.filter((one) => one.state !== "waiting").slice(-KEPT);
      items = [...items.filter((one) => one.state === "waiting"), ...done, pending];
      save();
    },
    patch(id: string, change: Partial<Pick<PendingAction, "state" | "used" | "told">>): void {
      items = items.map((one) => (one.id === id ? { ...one, ...change } : one));
      save();
    },
  };
}
