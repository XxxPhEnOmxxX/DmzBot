// A person's tokens for scripts: `dmzt_…`, shown once, kept as a hash, client scope only, 30 to 90 days (Q12, Q60).
import { createHash, randomBytes, randomUUID } from "node:crypto";

import { effectivePermissions, holdsAll, TOKEN_PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import type { CreateTokenRequest, ScriptTokenInfo } from "../../shared/identity/types.ts";
import { createAttempts, type Client, type IdentityContext } from "./attempts.ts";
import { withTransaction } from "./db.ts";
import { getPerson } from "./people.ts";
import { getProfile } from "./profiles.ts";
import { requireSensitive } from "./reauth.ts";

const DAY = 86_400_000;
const PREFIX_LENGTH = 9;

export type CreateTokenResult =
  | { status: "done"; token: string; info: ScriptTokenInfo }
  | { status: "reauth_required" | "forbidden" | "grant" }
  | { status: "blocked"; until: number };

/** The permissions written on a token: only the ones tokens may carry; an unknown word is ignored. */
export const parseTokenPermissions = (stored: unknown): Permission[] =>
  String(stored ?? "").split(" ").filter((word): word is Permission => (TOKEN_PERMISSIONS as readonly string[]).includes(word));

export function createScriptTokens(context: IdentityContext) {
  const { db, now, send, audit } = createAttempts(context);
  return {
    create(sessionId: string, input: CreateTokenRequest, client: Client): CreateTokenResult {
      const allowed = requireSensitive(db, sessionId, "token.create", now());
      if (allowed.status !== "ok") return allowed;
      const person = getPerson(db, allowed.personId)!;
      const held = effectivePermissions(person.profileId ? getProfile(db, person.profileId)?.permissions ?? new Set() : new Set());
      if (!holdsAll(held, input.permissions ?? [])) return { status: "grant" };
      const token = `dmzt_${randomBytes(32).toString("base64url")}`;
      const at = now();
      const info = { id: randomUUID(), name: input.name, prefix: token.slice(0, PREFIX_LENGTH), createdAt: at, expiresAt: at + input.days * DAY, lastUsedAt: null, permissions: [...(input.permissions ?? [])] };
      withTransaction(db, () => {
        db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, scopes, created_at, expires_at, permissions) VALUES (?, ?, ?, ?, ?, 'client', ?, ?, ?)")
          .run(info.id, person.id, info.name, createHash("sha256").update(token).digest("hex"), info.prefix, info.createdAt, info.expiresAt, info.permissions.join(" "));
        audit("token.created", person.id, client, person.id);
      });
      send("token-created", person, { other: input.name, days: input.days });
      return { status: "done", token, info };
    },

    /** The person's tokens that still work. */
    list(personId: string): ScriptTokenInfo[] {
      return db.prepare(`SELECT id, name, prefix, created_at AS createdAt, expires_at AS expiresAt, last_used_at AS lastUsedAt, permissions
        FROM script_tokens WHERE person_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at, rowid`)
        .all(personId, now()).map((row) => ({ ...row, permissions: parseTokenPermissions(row.permissions) }) as unknown as ScriptTokenInfo);
    },

    /** False when the token is not this person's or no longer works. */
    revoke(personId: string, id: string, client: Client = { origin: "" }): boolean {
      return withTransaction(db, () => {
        const revoked = db.prepare("UPDATE script_tokens SET revoked_at = ? WHERE id = ? AND person_id = ? AND revoked_at IS NULL")
          .run(now(), id, personId).changes > 0;
        if (revoked) audit("token.revoked", personId, client, personId);
        return revoked;
      });
    },
  };
}
