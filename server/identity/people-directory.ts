// The people of server mode as the other contexts see them: by the key that stays when an address changes. No module
// outside server/identity/ opens identity.db; every call here reads it again, with nothing kept between requests.
import type { DatabaseSync } from "node:sqlite";

import { nameFromEmail } from "../../shared/bot-owner.ts";
import { effectivePermissions } from "../../shared/identity/permissions.ts";
import type { PersonState } from "../../shared/identity/types.ts";
import { personKeyOf } from "../person-key.ts";
import { getProfile } from "./profiles.ts";

export interface DirectoryPerson {
  key: string;
  id: string;
  name: string;
  email: string;
}

export function createPeopleDirectory(db: DatabaseSync) {
  const rows = () => db.prepare("SELECT id, email, name, profile_id AS profileId, state FROM people ORDER BY email").all()
    .map((row) => {
      const id = String(row.id), email = String(row.email);
      return { key: personKeyOf(id), id, name: String(row.name).trim() || nameFromEmail(email), email, profileId: row.profileId as string | null, state: row.state as PersonState };
    });
  const activeRows = () => rows().filter((person) => person.state === "active");
  /** Anyone with an account, invited and disabled people too: `state` says which, and only "active" is here now. */
  const byKey = (key: string): (DirectoryPerson & { state: PersonState }) | null => {
    const found = rows().find((person) => person.key === key);
    return found ? { key, id: found.id, name: found.name, email: found.email, state: found.state } : null;
  };
  return {
    active: (): DirectoryPerson[] => activeRows().map(({ key, id, name, email }) => ({ key, id, name, email })),
    byKey,
    /** The person with this address, in any state, or null. */
    keyOfEmail: (email: string): string | null => {
      const address = email.trim().toLowerCase();
      return rows().find((person) => person.email === address)?.key ?? null;
    },
    isActive: (key: string): boolean => byKey(key)?.state === "active",
    /** A disabled person too: they still own their bots. */
    nameOf: (key: string): string | null => byKey(key)?.name ?? null,
    /** The keys of the active people who may manage bots, the owner among them. */
    managersOfBots: (): string[] => activeRows()
      .filter((person) => person.profileId && effectivePermissions(getProfile(db, person.profileId)?.permissions ?? new Set()).has("bots.manage"))
      .map((person) => person.key),
  };
}

export type PeopleDirectory = ReturnType<typeof createPeopleDirectory>;
