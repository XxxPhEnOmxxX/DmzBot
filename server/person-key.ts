import { createHash } from "node:crypto";

import type { SessionRecord } from "./identity/session-record.ts";

const hashed = (basis: string) => `p_${createHash("sha256").update(basis).digest("base64url").slice(0, 22)}`;

/** The key of a person of identity.db, from their id: a change of e-mail keeps it. */
export function personKeyOf(personId: string): string {
  return hashed(`person:${personId}`);
}

/** Hashed, so a message or a thread can carry it without handing other members a session id. */
export function personKey(session: Pick<SessionRecord, "id" | "email" | "userId" | "identityPerson">): string {
  if (session.identityPerson && session.userId) return personKeyOf(session.userId);
  return hashed(session.email ? `email:${session.email.trim().toLowerCase()}` : `session:${session.id}`);
}

/** A person another app relays (the Slack worker's onBehalfOf): the key their own session would have, by email,
 * or one by name when the app knows no email. */
export function relayedPersonKey(person: { email?: string; name?: string }): string {
  return person.email ? personKey({ id: "", email: person.email }) : hashed(`name:${(person.name ?? "").trim()}`);
}

/** A server of one person's own (own-home.ts oneOwner), with that person's address when its sign-in list names one admin.
 * Null on any other server. */
export type OwnServer = { admin: string | null } | null;
