// The bearer an engine is launched with for a conversation. It is part of the engine's launch contract, so it stays the
// same from turn to turn while what it grants does; the record behind it (index.ts internalCapabilities) is per turn.
// Security invariant: in server mode whoever asked for the turn (turn-actor.ts) is part of what it grants, so what one
// person's turn left running never calls with the permissions of the person whose turn came next: its bearer is refused.
// The conversation holds one bearer per slot, so a person asking again after someone else gets a new one, and the engine
// starts again whenever the person asking changes. Local mode names nobody, and one bearer serves every turn.
import { bearerForGrants, type SessionCredentials } from "../engine-prestart.ts";

export type BearerCapability = {
  threadId: string;
  botId: string;
  kind: string;
  connectorsFor?: string;
  /** Server mode: the person key of whoever asked for this turn; absent: nobody. */
  actor?: string;
  generation?: unknown;
  depth?: unknown;
  roomHandoffId?: unknown;
  skillAuthoring?: unknown;
};

export function sessionBearer(credentials: SessionCredentials, capability: BearerCapability, approval: unknown): string {
  const { generation: _turn, depth: _depth, roomHandoffId: _handoff, skillAuthoring: _skills, ...grants } = capability;
  const slot = `${grants.botId} ${grants.kind}${grants.connectorsFor ? ` ${grants.connectorsFor}` : ""}`;
  return bearerForGrants(credentials, grants.threadId, slot, JSON.stringify({ ...grants, approval }));
}

/** What the server keeps behind a minted bearer. Security invariant: the bearer of the engine's hooks names nobody, so it
 * carries none of the person's permissions. On Claude it sits in a file any program of the conversation can read; it opens
 * the hook route alone. Whoever asked still tells one person's hooks bearer from another's (`sessionBearer`). */
export function turnRecordOf<T extends { kind: string; actor?: string }>(capability: T): T {
  if (capability.kind !== "hooks") return capability;
  const { actor: _asked, ...record } = capability;
  return record as T;
}
