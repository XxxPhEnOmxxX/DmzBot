// What the rest of the server knows of a signed-in session. identity.db keeps the sessions (sessions.ts here); these types
// are the shape the server's other contexts read them in, and `SessionDirectory` the few questions it asks about them.
import type { SessionDeviceKind } from "../../shared/session-device.ts";
import type { SessionEndCode, SessionEndReason } from "../../shared/session-end.ts";
import type { TeamRole } from "../cloud-team.ts";

export type Scope = "admin" | "client";
export const SCOPES: readonly Scope[] = ["admin", "client"];

export interface SessionRecord {
  id: string;
  tokenHash: string;
  label: string;
  scopes: Scope[];
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  userId?: string;
  email?: string;
  membershipAuthority?: "portal" | "team";
  teamRole?: TeamRole;
  memberCheckedAt?: number;
  vouchedAt?: number;
  cookieOnly?: true;
  owner?: string;
  moveIn?: string;
  token?: true;
  fixedTerm?: true;
  deviceKind?: SessionDeviceKind;
  homeAddress?: string;
  audience?: "own" | "guest";
  pairedAgainAt?: number;
  installation?: string;
  /** Security: `userId` is a person's id in identity.db. Only that database's gate sets it; no sign-in input carries it. */
  identityPerson?: true;
}

/** What the UI may see: never the hash. */
export interface PublicSession {
  id: string;
  label: string;
  scopes: Scope[];
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  email?: string;
  owner?: string;
  teamRole?: TeamRole;
  token?: true;
  /** Who this device belongs to, when the server can tell and it is not just the device's own label. */
  person?: string;
  deviceKind?: SessionDeviceKind;
  audience?: "own" | "guest";
  pairedAgainAt?: number;
  installation?: string;
}

/** What the listeners hear about a session just opened. */
export type IssuedSession = Pick<SessionRecord, "id" | "scopes" | "email" | "teamRole" | "membershipAuthority"> & { pairingLabel: string };

export function cookieMaxAgeSeconds(session: { expiresAt: number }, now = Date.now()): number {
  return Math.max(1, Math.floor((session.expiresAt - now) / 1000));
}

/** The questions the server asks about sessions. In server mode identity.db answers them (identity/service.ts `takeOverSessions`);
 * the shell holds no session of its own. */
export interface SessionDirectory {
  authenticate(token: string | undefined): SessionRecord | null;
  redeemStreamTicket(ticket: string): SessionRecord | null;
  sessionEnd(token: string): SessionEndCode;
  renew(sessionId: string): boolean;
  isLive(sessionId: string): boolean;
  list(personName?: (record: SessionRecord) => string): PublicSession[];
  hasGuests(): boolean;
  hasOtherPeople(): boolean;
  hasChatOnlyAccess(): boolean;
  homeAddresses(): string[];
  onSessionIssued(listener: (session: IssuedSession) => void): () => void;
  onSessionRevoked(listener: (sessionId: string, reason: SessionEndReason) => void): () => void;
  membershipChanged(): void;
  recheckMembership(): void;
  revalidateEmailSessions(): void;
  issueStreamTicket(sessionId: string): { ticket: string; expiresAt: number };
  revoke(id: string, reason?: SessionEndReason): boolean;
  removeDevice(sessionId: string): boolean;
  close(): void;
}

/** A directory with no session: the starting point `takeOverSessions` fills in with identity.db's answers. */
export function createSessionShell(): SessionDirectory {
  return {
    authenticate: () => null,
    redeemStreamTicket: () => null,
    sessionEnd: () => "session_unknown",
    renew: () => false,
    isLive: () => false,
    list: () => [],
    hasGuests: () => false,
    hasOtherPeople: () => false,
    hasChatOnlyAccess: () => false,
    homeAddresses: () => [],
    onSessionIssued: () => () => {},
    onSessionRevoked: () => () => {},
    membershipChanged: () => {},
    recheckMembership: () => {},
    revalidateEmailSessions: () => {},
    issueStreamTicket: () => {
      throw new Error("no session to give a stream ticket to");
    },
    revoke: () => false,
    removeDevice: () => false,
    close: () => {},
  };
}
