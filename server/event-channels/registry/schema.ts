// Reads options against the entries they name. A lookup by name happens only here, so a type nobody registered is one
// answer everywhere, and what a flow uses is known for `requires`.
import { z } from "zod";

import type { ChannelListName, FlowProblem } from "../../../shared/event-channel.ts";
import { isSecretName } from "../../redact.ts";
import type { ChannelEntry, ChannelLists } from "./contract.ts";

type Issue = Pick<FlowProblem, "code" | "name" | "list" | "message"> & { path: PropertyKey[] };

const used = new WeakMap<ChannelLists, Map<ChannelEntry, Record<string, unknown>[]>>();

/** A copy of the lists that remembers which entries were looked up, with the options at each place. */
export function watchLists(lists: ChannelLists): { lists: ChannelLists; seen: ReadonlyMap<ChannelEntry, readonly Record<string, unknown>[]> } {
  const copy = { ...lists }, seen = new Map<ChannelEntry, Record<string, unknown>[]>();
  used.set(copy, seen);
  return { lists: copy, seen };
}

export function findEntry<List extends ChannelListName>(lists: ChannelLists, list: List, name: unknown): ChannelLists[List][number] | undefined {
  const found = (lists[list] as readonly ChannelEntry[]).find((entry) => entry.name === name);
  const seen = used.get(lists);
  if (found && seen && !seen.has(found)) seen.set(found, []);
  return found as ChannelLists[List][number] | undefined;
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const unknownEntry = (list: ChannelListName, name: unknown, path: PropertyKey[]): Issue =>
  ({ code: "unknown-entry", list, name: String(name), path, message: `This DmzBot has no "${String(name)}" in ${list}.` });

export function issuesOf(error: z.ZodError): Issue[] {
  return error.issues.flatMap((issue): Issue[] => {
    if (issue.code === "custom" && issue.params?.flow) {
      const flow = issue.params.flow as Issue;
      return [{ ...flow, path: [...issue.path] }];
    }
    if (issue.code === "unrecognized_keys") return issue.keys.map((key) => ({ code: "unknown-option", name: key, path: [...issue.path, key], message: `This DmzBot has no option "${key}" here.` }));
    return [{ code: "shape", path: [...issue.path], message: issue.message }];
  });
}

/** `value` as the entry its `key` names, with `common` beside that entry's own options. */
export function entryIssues(lists: ChannelLists, list: ChannelListName, key: string, value: unknown, common: z.ZodRawShape = {}): Issue[] {
  if (!isRecord(value)) return [{ code: "shape", path: [], message: "Expected an object." }];
  if (typeof value[key] !== "string") return [{ code: "shape", path: [key], message: `Say which one in "${key}".` }];
  const fits: NonNullable<ChannelEntry["fits"]>[] = [];
  let shape: z.ZodRawShape = { ...common, [key]: z.string() };
  for (let at: { key: string; list: ChannelListName } | undefined = { key, list }; at;) {
    const entry: ChannelEntry | undefined = findEntry(lists, at.list, value[at.key]);
    if (!entry) return [typeof value[at.key] === "string" ? unknownEntry(at.list, value[at.key], [at.key]) : { code: "shape", path: [at.key], message: `Say which one in "${at.key}".` }];
    used.get(lists)?.get(entry)?.push(value);
    shape = { ...shape, ...entry.options(lists) };
    if (entry.fits) fits.push(entry.fits);
    at = entry.variant;
  }
  const result = z.strictObject(shape).safeParse(value);
  if (!result.success) return issuesOf(result.error);
  return fits.flatMap((fit) => { const wrong = fit(value); return wrong ? [{ code: "shape", path: [wrong.option], message: wrong.message }] : []; });
}

const report = (ctx: z.RefinementCtx, issues: readonly Issue[]) => {
  for (const issue of issues) ctx.addIssue({ code: "custom", path: issue.path as (string | number)[], message: issue.message, params: { flow: issue } });
};

/** An option that is an entry with its options: `{ "kind": "hmac-sha256", "header": … }`. */
export const oneOf = (lists: ChannelLists, list: ChannelListName, key = "kind", common: z.ZodRawShape = {}) =>
  z.unknown().superRefine((value, ctx) => report(ctx, entryIssues(lists, list, key, value, common)));

/** An option that is only an entry's name. */
export const nameOf = (lists: ChannelLists, list: ChannelListName) =>
  z.string().superRefine((name, ctx) => { if (!findEntry(lists, list, name)) report(ctx, [unknownEntry(list, name, [])]); });

export const fieldName = z.string().regex(/^[a-z][A-Za-z0-9_]{0,39}$/, "A name: a letter, then letters, digits or _.");
export const slotName = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "A name: lower-case letters, digits or -.");
export const headerName = z.string().regex(/^[A-Za-z0-9-]{1,80}$/, "A header's name.");
/** Names joined by dots, never an expression. */
export const valuePath = z.string().max(300).regex(/^(?:@header\.[A-Za-z0-9-]+|@body|(?:@body\.)?[^\s.@[\](){}*?]+(?:\.[^\s.@[\](){}*?]+)*)$/, "Names joined by dots, such as order.id.");

/** Where a field is: in the event, or its type itself, whichever side it came from. */
export const fieldPath = z.union([z.literal("@type"), valuePath]);

const KEEP_IT = "A flow never holds one: keep it in the channel and name it in \"secret\", which sends it in a header. A system that takes it only in the address needs a connected app instead.";

const secretNames = (value: unknown): string[] => (typeof value === "object" && value !== null
  ? Object.entries(value).flatMap(([key, one]) => (typeof one === "string" ? (one && !one.startsWith("@") && isSecretName(key) ? [key] : []) : secretNames(one)))
  : []);
/** What a call sends. A value under a secret's name is refused, unless it only marks a place, such as "@cursor". */
export const args = z.record(z.string().max(100), z.unknown()).superRefine((value, ctx) => report(ctx, secretNames(value).map((name) =>
  ({ code: "secret", name, path: [], message: `"${name}" looks like it holds a password or key. ${KEEP_IT}` }))));

/** An address a call may name. Security: a key in it would end up in the other system's own logs. */
export const publicUrl = z.url({ protocol: /^https?$/ }).max(2_000).superRefine((value, ctx) => {
  if (!URL.canParse(value)) return;
  const { username, password, searchParams } = new URL(value);
  if (username || password || [...searchParams].some(([name, one]) => one && isSecretName(name))) report(ctx, [{ code: "secret", path: [], message: `This address holds a password or key. ${KEEP_IT}` }]);
});
