// The people of a server-mode fixture, written straight into its identity.db: each one signed in, just reauthenticated,
// and holding a script token of its own. There is no sign-in route for tests (ADR 0016 §3.2).
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { effectivePermissions, TOKEN_PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { openIdentityDb } from "../identity/db.ts";
import { createPerson, findPerson, type Person } from "../identity/people.ts";
import { createProfile, getProfile } from "../identity/profiles.ts";
import { createScriptTokens } from "../identity/script-tokens.ts";
import { IDENTITY_SESSION_COOKIE } from "../identity/server-mode.ts";
import { createSession } from "../identity/sessions.ts";
import { identityContext, recordingMail } from "../identity/test-fixtures.ts";
import { fixtureApi, type FixtureApi } from "./fixture-fetch.ts";

export interface SeedPerson {
  /** A profile already on the server ("owner", "admin", "member"); without it, a new profile holding exactly `permissions`. */
  profile?: string;
  permissions?: readonly Permission[];
  /** The name of that new profile; a unique one when absent. */
  profileName?: string;
  /** A synthetic address, `@acme.test` by default; an address already there signs that person in again. */
  email?: string;
  name?: string;
}

export interface SeededPerson {
  person: Person;
  profileId: string;
  sessionId: string;
  /** `name=value`, ready for a Cookie header. */
  cookie: string;
  /** A `dmzt_` token of the same person, with the everyday permissions the profile holds and never an administrative one. */
  token: string;
}

const shortId = () => randomUUID().slice(0, 8);

function seedPerson(db: DatabaseSync, input: SeedPerson): SeededPerson {
  // Seeded again (pnpm dev:seed run twice), a person keeps the profile they have and gets a new session.
  const existing = input.email ? findPerson(db, input.email) : null;
  const profileId = existing?.profileId ?? input.profile
    ?? createProfile(db, "cli", { name: input.profileName ?? `Fixture ${shortId()}`, permissions: [...input.permissions ?? []], requiresCode: false }).id;
  const email = input.email ?? (profileId === "owner" ? "owner@acme.test" : `person-${shortId()}@acme.test`);
  const person = existing ?? findPerson(db, email) ?? createPerson(db, { email, profileId, state: "active", name: input.name }, "cli");
  const session = createSession(db, { person, deviceId: null, verified: true });
  // As if the person had just proved themselves again, which the sensitive routes (and making a token) ask for.
  db.prepare("UPDATE sessions SET reauth_at = ? WHERE id = ?").run(Date.now(), session.id);
  const held = effectivePermissions(getProfile(db, person.profileId ?? profileId)?.permissions ?? new Set());
  const made = createScriptTokens(identityContext(db, recordingMail(), Date.now)).create(
    session.id,
    { name: "Fixture", days: 30, permissions: TOKEN_PERMISSIONS.filter((permission) => held.has(permission)) },
    { origin: "203.0.113.7" },
  );
  if (made.status !== "done") throw new Error(`the fixture's token was refused: ${made.status}`);
  return { person, profileId: person.profileId ?? profileId, sessionId: session.id, cookie: `${IDENTITY_SESSION_COOKIE}=${session.token}`, token: made.token };
}

/** What a launcher hands a test in server mode: the owner's cookie and token, the environment the `control-dmz` verbs
 * read, and requests through the reverse proxy as the owner. */
export interface FixtureOwner {
  auth: { cookie: string; token: string; env: { DMZBOT_URL: string; DMZBOT_TOKEN: string } };
  api: FixtureApi;
}

/** A person of a server-mode fixture, and requests through the reverse proxy as them. Where a test paired a device, it
 * seeds a person instead: the pairing's `client` scope is the "member" profile, and `admin` the "admin" profile. */
export interface FixturePerson extends SeededPerson {
  api: FixtureApi;
}

/** Seeds one person into the server-mode fixture that keeps `dataDir` and listens at `url`. */
export function seedFixturePerson(dataDir: string, url: string, input: SeedPerson): FixturePerson {
  const [seeded] = seedIdentity({ dataDir, people: [input] });
  return { ...seeded!, api: fixtureApi(url, seeded!) };
}

/** Seeds the owner of the server-mode fixture that keeps `dataDir` and listens at `url`. */
export function seedOwner(dataDir: string, url: string): FixtureOwner {
  return ownerAt(seedIdentity({ dataDir, people: [{ profile: "owner" }] })[0]!, url);
}

/** The owner already seeded (before the server started, say), once the server listens at `url`. */
export function ownerAt(owner: SeededPerson, url: string): FixtureOwner {
  return { auth: { cookie: owner.cookie, token: owner.token, env: { DMZBOT_URL: url, DMZBOT_TOKEN: owner.token } }, api: fixtureApi(url, owner) };
}

/** Writes `people` into the identity.db of `dataDir`, in order. */
export function seedIdentity({ dataDir, people }: { dataDir: string; people: readonly SeedPerson[] }): SeededPerson[] {
  const db = openIdentityDb(dataDir);
  try {
    return people.map((input) => seedPerson(db, input));
  } finally {
    db.close();
  }
}
