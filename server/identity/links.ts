// The one-use tokens sent as links. Only their hash is kept, and the token travels in the URL's fragment, which reaches
// neither the server's logs nor a Referer.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { LinkKind } from "../../shared/identity/types.ts";
import { withTransaction } from "./db.ts";

export const LINK_TTL_MS: Record<LinkKind, number> = {
  invite: 72 * 3_600_000,
  reset: 30 * 60_000,
  unlock: 15 * 60_000,
  "email-confirm": 30 * 60_000,
  setup: 3_600_000,
};

const PAGES: Record<LinkKind, string> = { invite: "convite", reset: "redefinir", unlock: "desbloquear", "email-confirm": "confirmar", setup: "configurar" };

export const linkUrl = (publicUrl: string, kind: LinkKind, token: string): string => `${publicUrl.replace(/\/+$/, "")}/${PAGES[kind]}#${token}`;

export interface Link {
  id: string;
  personId: string;
  newEmail: string | null;
  createdBy: string;
  expiresAt: number;
}

const COLUMNS = "id, person_id AS personId, new_email AS newEmail, created_by AS createdBy, expires_at AS expiresAt";
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

/** A new token for the person. An earlier one of the same kind that was not used stops working. */
export function issueLink(
  db: DatabaseSync,
  input: { kind: LinkKind; personId: string; createdBy: string; ttlMs?: number; newEmail?: string },
  now: number = Date.now(),
): { token: string; id: string; expiresAt: number } {
  const token = randomBytes(32).toString("base64url");
  const id = randomUUID();
  const expiresAt = now + (input.ttlMs ?? LINK_TTL_MS[input.kind]);
  withTransaction(db, () => {
    db.prepare("DELETE FROM links WHERE person_id = ? AND kind = ? AND used_at IS NULL").run(input.personId, input.kind);
    db.prepare("INSERT INTO links (id, kind, person_id, token_hash, new_email, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, input.kind, input.personId, hashOf(token), input.newEmail ?? null, input.createdBy, now, expiresAt);
  });
  return { token, id, expiresAt };
}

/** What a live token stands for, without using it up: a page opening must change nothing. */
export function checkLink(db: DatabaseSync, token: string, kind: LinkKind, now: number = Date.now()): Link | null {
  return (db.prepare(`SELECT ${COLUMNS} FROM links WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > ?`)
    .get(hashOf(token), kind, now) ?? null) as Link | null;
}

/** Uses the token up. Only the first caller gets it. */
export function consumeLink(db: DatabaseSync, token: string, kind: LinkKind, now: number = Date.now()): Link | null {
  return (db.prepare(`UPDATE links SET used_at = ? WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > ? RETURNING ${COLUMNS}`)
    .get(now, hashOf(token), kind, now) ?? null) as Link | null;
}
