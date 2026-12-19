// A person's own name, "about you" and photo asked for through a bot on a server (2026-12-18-07, item 11). Each goes through
// the function their own screen uses: the name through the account's rename (audited as person.renamed), the rest through
// the member profile. Nothing here touches the one profile of the server's owner (cfg.profile).
import { changeNameRequestSchema } from "../../shared/identity/types.ts";
import type { OwnProfile } from "../app-settings/owner-scope.ts";
import type { MemberProfile, MemberProfilePatch } from "./cloud-team-host.ts";

export interface OwnProfileDeps {
  /** The person of identity.db with this key, with the account's name; null for anyone unknown. */
  person(key: string): { id: string; email: string; name: string } | null;
  /** The account's own rename. */
  rename(personId: string, name: string): void;
  profile(session: { id: string; email: string; userId: string; identityPerson: true }): MemberProfile;
  save(session: { id: string; email: string; userId: string; identityPerson: true }, patch: MemberProfilePatch): MemberProfile;
  /** After a save: the person's own windows show it. */
  changed(): void;
}

export function createOwnProfile(deps: OwnProfileDeps): OwnProfile {
  const sessionOf = (key: string) => {
    const person = deps.person(key);
    return person ? { id: "", email: person.email, userId: person.id, identityPerson: true as const } : null;
  };
  return {
    read(key) {
      const session = sessionOf(key);
      const own = session ? deps.profile(session) : null;
      // The name is the account's, the one `rename` changes: a person who never chose one still has it, so the card and
      // Undo read it here and never an empty name (the member profile shows only a chosen one).
      return { name: deps.person(key)?.name ?? own?.name ?? "", aboutMe: own?.aboutMe ?? "", avatarUrl: own?.avatarUrl ?? "" };
    },
    async save(key, patch) {
      const session = sessionOf(key);
      if (!session) return "This account is not here any more.";
      const { name, aboutMe, avatarUrl } = patch;
      if (name !== undefined) {
        const given = changeNameRequestSchema.safeParse({ name });
        if (!given.success) return "Your name takes 1 to 80 characters, with no control characters.";
        deps.rename(session.userId, given.data.name);
      }
      if (aboutMe !== undefined || avatarUrl !== undefined) {
        deps.save(session, { ...(aboutMe !== undefined ? { aboutMe } : {}), ...(avatarUrl !== undefined ? { avatarUrl } : {}) });
      }
      deps.changed();
      return null;
    },
  };
}
