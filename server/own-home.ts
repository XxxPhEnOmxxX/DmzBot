// A server of one person's own (`dmzbot serve` on their VPS or Mac mini): only its owner signs in, so it takes their
// computer. Security: only where nobody else signs in, so no one else's bots or turns ever reach a computer lent this way,
// and never a Cloud, a team's Cloud or a hosted workspace.
import { nameFromEmail } from "../shared/bot-owner.ts";
import type { OwnServer } from "./person-key.ts";
import { may, type RequestAuth } from "./request-auth.ts";
import type { SessionRecord } from "./identity/session-record.ts";

export interface OwnServerFacts {
  /** A Cloud home, a team's Cloud or a hosted workspace: DmzBot or an organization runs it, never one person. */
  managed: boolean;
  /** Others sign in here: a team, an organization's members, or members on the sign-in list. */
  shared: boolean;
  /** The sign-in list's admins: addresses, or "@domain" for everyone there. */
  admins: readonly string[];
  /** Someone else signs in with a link made for them (chat and approvals only). Security: their turns must never reach
   * a computer lent to this server, so while one can sign in it is no single-owner home; its owner stays its owner. */
  guests?: boolean;
}

/** Nobody but one person signs in here: no members, and at most one admin, named by address. */
export function oneOwner(facts: OwnServerFacts): boolean {
  if (facts.managed || facts.shared) return false;
  return facts.admins.length === 0 || (facts.admins.length === 1 && !facts.admins[0]!.startsWith("@"));
}

/** The request is that one person's own: a session that manages the server, by the one admin's address when the sign-in
 * list names one. */
export function ownServerOwner(facts: OwnServerFacts, auth: RequestAuth): boolean {
  if (!oneOwner(facts) || auth.kind !== "session" || !may(auth, "server.manage")) return false;
  const email = auth.session.email?.trim().toLowerCase();
  return !email || facts.admins.length === 0 || facts.admins[0] === email;
}

/** The profile's name for the profile's own address, and for the one admin's; anyone else by their address. */
export function selfHostedPersonName(session: Pick<SessionRecord, "email" | "label">, admins: readonly string[], profile?: { name?: string; email?: string }): string {
  const email = session.email?.trim().toLowerCase();
  const theirs = Boolean(email) && (email === profile?.email?.trim().toLowerCase() || (oneOwner({ managed: false, shared: false, admins }) && admins[0] === email));
  return (theirs && profile?.name?.trim()) || (email ? nameFromEmail(email) : session.label.trim());
}

/** `facts()` is read on every ask, so a sign-in list changed in Settings counts at once. */
export function createOwnHome({ facts }: { facts(): OwnServerFacts }) {
  return {
    owner: (auth: RequestAuth): auth is Extract<RequestAuth, { kind: "session" }> => ownServerOwner(facts(), auth),
    ownServer: (): OwnServer => { const known = facts(); return oneOwner(known) ? { admin: known.admins[0] ?? null } : null; },
    takesMove: () => { const known = facts(); return oneOwner(known) && !known.guests; },
  };
}
