// Which turn bearers a sandboxed process may be launched with (brokered-spawn.ts, change 2026-12-14-27): the ones the
// server minted and still holds. A conversation's own bearer counts with no turn live, for an engine started ahead of its
// turn carries it (engine-prestart.ts). What a bearer may do is judged on each request, only while its turn is live.
import type { SessionCredentials } from "../engine-prestart.ts";

export function mintedTurnBearers(conversations: SessionCredentials, live: ReadonlyMap<string, unknown>): (value: string) => boolean {
  return (value) => live.has(value) || [...conversations.values()].some((slots) => [...slots.values()].some((held) => held.token === value));
}
