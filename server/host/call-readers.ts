// Who a scheduled call is for: it opens a room with its bots, so whoever makes, changes, opens or answers for one reads
// every bot in it (ADR 0011). Holding server.manage reads no bot. Asked again at its time, as things then are.
import type { Permission } from "../../shared/identity/permissions.ts";
import type { VisibleSet, Viewer } from "../bot-visibility.ts";
import type { CalendarCall } from "../calendar-calls.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";

export interface CallReadersDeps {
  visibleFor(auth: RequestAuth): VisibleSet;
  visibleTo(viewer: Viewer): VisibleSet;
  /** identity.db's people as they are now (identity/people-directory.ts). */
  people: { byKey(key: string): { email?: string } | null; permissionsOf(key: string): ReadonlySet<Permission> | null; canManageBots(key: string): boolean };
}

export function createCallReaders({ visibleFor, visibleTo, people }: CallReadersDeps) {
  const all = (visible: VisibleSet, botIds: readonly string[]) => botIds.every((id) => visible.reads(id));
  return {
    reads: (auth: RequestAuth, botIds: readonly string[]): boolean => all(visibleFor(auth), botIds),
    seesRoom: (auth: RequestAuth, groupId: string): boolean => visibleFor(auth).group(groupId),
    author: (auth: RequestAuth): string | undefined => (auth.kind === "session" ? personKey(auth.session) : undefined),
    /** Whether it may start now. One nobody answers for waits until someone who reads its bots saves it. */
    mayRun(call: CalendarCall): boolean {
      const person = call.createdBy;
      if (person === undefined || !people.permissionsOf(person)?.has("server.manage")) return false;
      const email = people.byKey(person)?.email;
      return all(visibleTo({ kind: "member", person, ...(email ? { email } : {}), ...(people.canManageBots(person) ? { manages: true as const } : {}) }), call.botIds);
    },
  };
}

export type CallReaders = ReturnType<typeof createCallReaders>;
