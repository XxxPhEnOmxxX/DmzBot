// The authority a person has over a bot's cards from a messenger, where there is no session of the web: their own, as it
// is now, with nothing administrative but the trust in their bot (spec 2026-12-27-84, D4). Security invariant: nothing of
// it outlives the answer, and what it does is judged by the same functions as a tap on the web.
import type { DecisionVia } from "../decision-log.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { messengerSendId } from "../messenger-lines.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { asNarrowed } from "../request-context.ts";
import type { CardAnswer, MessengerAsksDeps } from "./messenger-asks.ts";

export interface MessengerCardsDeps {
  people: Pick<PeopleDirectory, "byKey" | "permissionsOf">;
  /** Why this caller may not answer that card, or null. */
  refusal(auth: RequestAuth, threadId: string, requestId: string, behavior: string): string | null;
  respond(input: { auth: RequestAuth; threadId: string; requestId: string; behavior: "allow" | "deny" | "answer"; message?: string; via: Extract<DecisionVia, "messenger">; sendId: string }): Promise<{ ok: boolean; status?: number }>;
}

export function createMessengerCards({ people, refusal, respond }: MessengerCardsDeps): Pick<MessengerAsksDeps, "mayAnswer" | "answer"> {
  function authOf(key: string): RequestAuth | null {
    const person = people.byKey(key), permissions = people.permissionsOf(key);
    if (person?.state !== "active" || !permissions) return null;
    const now = Date.now();
    return {
      kind: "session", via: "bearer",
      session: { id: `messenger:${person.id}`, tokenHash: "", label: person.name, email: person.email, userId: person.id, identityPerson: true, createdAt: now, lastSeenAt: now, expiresAt: now },
      principal: { personId: person.id, profile: { id: "", kind: "member" }, permissions, credential: "token" },
    };
  }

  return {
    mayAnswer: (person, threadId, requestId) => {
      const key = personKeyOf(person);
      return asNarrowed(key, () => { const auth = authOf(key); return auth !== null && refusal(auth, threadId, requestId, "allow") === null; });
    },
    answer: ({ person, key: message, ...answer }: CardAnswer) => {
      const key = personKeyOf(person);
      return asNarrowed(key, async () => {
        const auth = authOf(key);
        return auth ? await respond({ auth, ...answer, via: "messenger", sendId: messengerSendId(message) }) : { ok: false, status: 403 };
      });
    },
  };
}
