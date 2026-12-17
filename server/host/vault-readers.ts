// Whose saved secrets a turn and a Settings session reach. On a server a secret a person typed into a card in their own
// private chat is theirs alone: no other person's chat, shared chat, group chat or routine reaches it, and no admin sees
// it. In local mode every secret is the install's, as it always was.
import { audienceMember, type Audience } from "../audience.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { TEAM_READER, type VaultReader } from "../vault-store.ts";

export interface VaultReadersDeps {
  team: boolean;
  audienceOf(threadId: string): Audience;
  personOf(auth: Extract<RequestAuth, { kind: "session" }>): string;
  /** Who asked for the turn running in this conversation: null for nobody, undefined when no turn runs there. */
  actorOf?(threadId: string): string | null | undefined;
}

export function createVaultReaders(deps: VaultReadersDeps) {
  /** Whose a secret saved from a card in this conversation is: the person it is private to, null for the company's, and
   * undefined where secrets are nobody's own (local mode). */
  const keeper = (threadId: string): string | null | undefined => (deps.team ? audienceMember(deps.audienceOf(threadId)) : undefined);
  return {
    keeper,
    /** A turn in this conversation: the team's secrets, and the person's own whose private chat it is. */
    turn(threadId: string): VaultReader {
      if (!deps.team) return TEAM_READER;
      // Security: a turn nobody or someone else asked for (a routine's in that person's chat) reads none of theirs.
      const person = keeper(threadId), actor = deps.actorOf?.(threadId);
      return { person: actor === undefined || actor === person ? person ?? null : null, team: true };
    },
    /** Settings → Vault: an admin sees the team's (and on a team their own), anyone else only their own. */
    viewer(auth: RequestAuth): VaultReader {
      return { person: deps.team && auth.kind === "session" ? deps.personOf(auth) : null, team: may(auth, "connectors.manage") };
    },
  };
}

export type VaultReaders = ReturnType<typeof createVaultReaders>;
