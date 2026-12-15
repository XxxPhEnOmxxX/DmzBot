// Who asked for a turn that POST /api/testing/internal-capability opens, so an e2e in server mode can call the internal
// routes as a person's turn would. SECURITY: it takes the key only a test launcher sets, the one the route itself asks
// for, and a build without the release mark. The server bundle is to define the mark (2026-12-13-05, task 11:
// docs/changes/decisions.md, gancho-de-teste-da-05 and contratos-da-tarefa-3-da-05); until then the key alone keeps it off
// in a release, as it keeps the test routes off.
import { timingSafeEqual } from "node:crypto";

import { personOrigin, type TurnOrigin } from "./turn-actor.ts";

declare const __DMZ_RELEASE_BUILD__: boolean | undefined;

declare const held: unique symbol;
/** Proof that a request brought the launcher's key: only `testingKey` makes one. */
export type TestingKey = { readonly [held]: true };
const KEYS = new WeakSet<object>();

export function testingKey(expected: string | undefined, presented: string | string[] | undefined): TestingKey | null {
  const wanted = Buffer.from(expected ?? ""), got = Buffer.from(typeof presented === "string" ? presented : "");
  if (!wanted.length || got.length !== wanted.length || !timingSafeEqual(got, wanted)) return null;
  const key = Object.freeze({}) as TestingKey;
  KEYS.add(key);
  return key;
}

type Line = Parameters<typeof personOrigin>[0][number];

/** Whoever wrote the conversation's last line by a person, from the server's own records; null, for nothing to be
 * recorded, without the key and in a release. */
export function testingTurnOrigin(key: TestingKey | null, lines: readonly Line[]): TurnOrigin | null {
  if (typeof __DMZ_RELEASE_BUILD__ !== "undefined" && __DMZ_RELEASE_BUILD__) return null;
  if (!key || !KEYS.has(key)) return null;
  return personOrigin([lines.findLast((line) => line?.role === "user")]);
}
