// What a change touched, one key per fact, and what of it is no longer as the change left it (2026-12-27-88). An undo asks
// this of the state and not of the history, so a change made by any way is noticed. Keys: `bot:<id>.<fact>`,
// `unit:<id>.<fact>`, `resource:<family>:<name>`, and those of the channels, which keep a revision of their own.
// Security: what is kept is ids, levels and digests, never a text; and what is told of a node is only its name, to who sees it.
import { isDeepStrictEqual } from "node:util";

import type { ServerLineKey } from "../server-lines.ts";
import type { StoredOperation, Touched } from "./changes.ts";

/** The facts operations touch, by operation. */
export type Touches = (kept: StoredOperation) => readonly string[];
export type ValueOf = (key: string) => unknown;

const NODE_FACT = /^((?:bot|unit):[^.]+)\.(.+)$/;
/** A key of a bot or a group, in its parts. */
export function factOf(key: string): { kind: "bot" | "unit"; id: string; fact: string } | null {
  const [, node, fact] = NODE_FACT.exec(key) ?? [];
  if (!node || !fact) return null;
  const at = node.indexOf(":");
  return { kind: node.slice(0, at) as "bot" | "unit", id: node.slice(at + 1), fact };
}

/** As it reads back from where it is kept. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value ?? null));

/** Asked once everything the change does is in place. */
export function touchedBy(kept: readonly StoredOperation[], touches: (op: string) => Touches | undefined, valueOf: ValueOf): Touched[] {
  return [...new Set(kept.flatMap((one) => touches(one.op)?.(one) ?? []))].map((key) => ({ key, after: plain(valueOf(key)) }));
}

/** The first fact that is not as the change left it. */
export const changedSince = (touched: readonly Touched[], valueOf: ValueOf): string | null =>
  touched.find(({ key, after }) => !isDeepStrictEqual(plain(valueOf(key)), after))?.key ?? null;

/** What to say of it. `nameOf` takes a node, or a resource by its key, and answers null for what the person may not see. */
export function sinceLine(key: string, nameOf: (id: string) => string | null): { line: ServerLineKey; params?: Record<string, string> } {
  const at = factOf(key);
  if (!at && !key.startsWith("resource:")) return { line: "server.studio.refused.since" };
  const name = nameOf(at ? `${at.kind}:${at.id}` : key);
  if (name === null) return { line: "server.studio.since.hidden" };
  const line: ServerLineKey = !at ? "server.studio.since.resource" : at.fact === "group" ? "server.studio.since.group" : at.fact === "coordinator" ? "server.studio.since.coordinator"
    : at.fact.startsWith("person:") || at.fact === "people" ? "server.studio.since.people" : "server.studio.since.node";
  return { line, params: { name } };
}
