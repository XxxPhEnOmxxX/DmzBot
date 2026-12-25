// The names of the groups, one read for the whole screen, so that @<group name> is offered, drawn and routed in a room
// as the server routes it (D6). Every group and its name is in everyone's view of the structure.
import { useEffect, useSyncExternalStore } from "react";

import { useIdentity } from "@/identity/use-identity";
import { listenLiveFrames } from "@/lib/live-events";
import { loadOrg } from "@/lib/org-api";

let names: ReadonlyMap<string, string> = new Map();
let watching = false;
const listeners = new Set<() => void>();

export function setGroupNames(groups: ReadonlyArray<{ id: string; name: string }>): void {
  names = new Map(groups.map((group) => [group.id, group.name]));
  for (const listener of listeners) listener();
}

export const groupNameOf = (member: { unitId?: string }): string | undefined => (member.unitId ? names.get(member.unitId) : undefined);

async function read(): Promise<void> {
  const result = await loadOrg();
  if (result.ok && Array.isArray(result.data?.units)) setGroupNames(result.data.units);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The names as they are, read once a room here has a bot in a group and again when the groups change. */
export function useGroupNames(members: ReadonlyArray<{ unitId?: string }>): ReadonlyMap<string, string> {
  const signedIn = useIdentity().status === "server";
  const wanted = signedIn && members.some((member) => member.unitId);
  useEffect(() => {
    if (!wanted || watching) return;
    watching = true;
    // `identity` is not in the shared frame union (src/lib/org-events.ts reads it the same way).
    listenLiveFrames({ onFrame: (frame: { kind?: string }) => { if (frame.kind === "org") void read(); }, onMissedFrames: () => void read() });
    void read();
  }, [wanted]);
  return useSyncExternalStore(subscribe, () => names, () => names);
}
