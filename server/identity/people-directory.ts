// The people of server mode as the other contexts see them: by the key that stays when an address changes. No module
// outside server/identity/ opens identity.db; every call here reads it again, with nothing of a
// person kept between requests.
import type { DatabaseSync } from "node:sqlite";

import { nameFromEmail } from "../../shared/bot-owner.ts";
import { isAdministrative, type Permission } from "../../shared/identity/permissions.ts";
import type { PersonState } from "../../shared/identity/types.ts";
import { personKeyOf } from "../person-key.ts";
import { narrowedHere } from "../request-context.ts";
import { getProfile } from "./profiles.ts";

export interface DirectoryPerson {
  key: string;
  id: string;
  name: string;
  email: string;
}

export function createPeopleDirectory(db: DatabaseSync) {
  /** The key of each id and back. A key is made from the id alone, so only this may be kept: whether the person is still
   * there, and how they are, is read each time. */
  let keys = new Map<string, string>(), ids = new Map<string, string>();
  const keyOf = (id: string): string => {
    let key = keys.get(id);
    if (key === undefined) { key = personKeyOf(id); keys.set(id, key); ids.set(key, id); }
    return key;
  };
  const read = (rest: string, ...values: string[]) => db.prepare(`SELECT id, email, name, profile_id AS profileId, state, language FROM people ${rest}`).all(...values)
    .map((row) => {
      const id = String(row.id), email = String(row.email);
      return { key: keyOf(id), id, name: String(row.name).trim() || nameFromEmail(email), chosen: String(row.name).trim(), email, profileId: row.profileId as string | null, state: row.state as PersonState, language: String(row.language ?? "") };
    });
  const rows = () => read("ORDER BY email");
  const rowOf = (key: string) => {
    if (!ids.has(key)) {
      keys = new Map(); ids = new Map();
      for (const { id } of db.prepare("SELECT id FROM people").all()) keyOf(String(id));
    }
    const id = ids.get(key);
    return id === undefined ? undefined : read("WHERE id = ?", id)[0];
  };
  const activeRows = () => rows().filter((person) => person.state === "active");
  const ownerKey = (): string | undefined => activeRows().find((person) => person.profileId === "owner")?.key;
  const activeRow = (key: string) => { const person = rowOf(key); return person?.state === "active" ? person : undefined; };
  const heldBy = (person: { profileId: string | null } | undefined): ReadonlySet<Permission> | null => {
    const profile = person?.profileId ? getProfile(db, person.profileId) : null;
    return profile && profile.permissions;
  };
  const nowOf = (key: string): ReadonlySet<Permission> | null => {
    const held = heldBy(activeRow(key));
    return held && narrowedHere(key) ? new Set([...held].filter((one) => one === "bots.trust" || !isAdministrative(one))) : held;
  };
  const manages = (person: { profileId: string | null }) => heldBy(person)?.has("bots.manage") === true;
  const entryOf = (found: ReturnType<typeof rowOf>): (DirectoryPerson & { state: PersonState }) | null =>
    (found ? { key: found.key, id: found.id, name: found.name, email: found.email, state: found.state } : null);
  /** Anyone with an account, invited and disabled people too: `state` says which, and only "active" is here now. */
  const byKey = (key: string): (DirectoryPerson & { state: PersonState }) | null => {
    return entryOf(rowOf(key));
  };
  return {
    /** The active owner of the server. */
    ownerKey,
    /** Everyone with an account, in any state: the inbox keeps a deactivated person's, and tells nobody else of it. */
    everyone: (): Array<DirectoryPerson & { state: PersonState }> => rows().map(({ key, id, name, email, state }) => ({ key, id, name, email, state })),
    active: (): DirectoryPerson[] => activeRows().map(({ key, id, name, email }) => ({ key, id, name, email })),
    byKey,
    /** The same by id. */
    byId: (id: string) => entryOf(read("WHERE id = ?", id)[0]),
    /** The person with this address, in any state, or null. */
    keyOfEmail: (email: string): string | null => {
      const address = email.trim().toLowerCase();
      return read("WHERE email = ?", address)[0]?.key ?? null;
    },
    isActive: (key: string): boolean => byKey(key)?.state === "active",
    /** The name this person chose, and null when they chose none: what a greeting, a turn's instructions and a warning
     * say. `nameOf` fills the gap from the address, for a list that needs something to show. */
    chosenNameOf: (key: string): string | null => rowOf(key)?.chosen || null,
    /** The language on this person's account; empty is automatic, and for anyone unknown. */
    languageOf: (key: string): string => rowOf(key)?.language ?? "",
    /** The active people who chose a name. */
    activeByChosenName: (): Array<{ name: string }> => activeRows().flatMap(({ chosen }) => (chosen ? [{ name: chosen }] : [])),
    /** A disabled person too: they still own their bots. */
    nameOf: (key: string): string | null => byKey(key)?.name ?? null,
    /** What this person's profile lets them do as it is now, less in a request that is narrowed; null for anyone unknown, not active or without a profile. */
    permissionsOf: (key: string): ReadonlySet<Permission> | null => nowOf(key),
    /** The keys of the active people who may manage bots, the owner among them. */
    managersOfBots: (): string[] => activeRows().filter(manages).map((person) => person.key),
    /** The keys of the active people who may manage the server's AI providers, the owner among them. */
    managersOfProviders: (): string[] => activeRows().filter((person) => heldBy(person)?.has("providers.manage")).map((person) => person.key),
    /** Whether this person is active and holds bots.manage in their profile as it is now. */
    canManageBots: (key: string): boolean => nowOf(key)?.has("bots.manage") === true,
  };
}

export type PeopleDirectory = ReturnType<typeof createPeopleDirectory>;
