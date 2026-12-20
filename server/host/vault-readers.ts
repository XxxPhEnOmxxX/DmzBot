// Whose saved secrets a turn and a Settings session reach. A secret a person typed into a card in their own
// private chat is theirs alone: no other person's chat, shared chat, group chat or routine reaches it, and no admin sees
// it.
import { audienceMember, type Audience } from "../audience.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import type { VaultReader } from "../vault-store.ts";

export interface VaultReadersDeps {
  audienceOf(threadId: string): Audience;
  personOf(auth: Extract<RequestAuth, { kind: "session" }>): string;
  /** Who asked for the turn running in this conversation: null for nobody, undefined when no turn runs there. */
  actorOf?(threadId: string): string | null | undefined;
}

export function createVaultReaders(deps: VaultReadersDeps) {
  /** Whose a secret saved from a card in this conversation is: the person it is private to, or null for the company's. */
  const keeper = (threadId: string): string | null => audienceMember(deps.audienceOf(threadId));
  return {
    keeper,
    /** A turn in this conversation: the team's secrets, and the person's own whose private chat it is. */
    turn(threadId: string): VaultReader {
      // Security: a turn nobody or someone else asked for (a routine's in that person's chat) reads none of theirs.
      const person = keeper(threadId), actor = deps.actorOf?.(threadId);
      return { person: actor === undefined || actor === person ? person : null, team: true };
    },
    /** Settings → Vault: an admin sees the team's and their own, anyone else only their own. */
    viewer(auth: RequestAuth): VaultReader {
      return { person: auth.kind === "session" ? deps.personOf(auth) : null, team: may(auth, "connectors.manage") };
    },
  };
}

export type VaultReaders = ReturnType<typeof createVaultReaders>;
