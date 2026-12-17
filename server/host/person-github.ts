// Each person's own GitHub in server mode (2026-12-17-21, PR 4): whose sign-in a conversation's git may use. Only the
// person whose conversation it is, only in a turn that acts for them (host/acting-person.ts: never a routine, a webhook,
// a room or a turn someone else joined), and only while their connection serves that bot. Every answer is read when asked,
// never kept: the box asks again on each git request.
export interface PersonGithubDeps {
  /** The person a conversation is private to, or null (host/cloud-team-host.ts ownerOf). */
  ownerOf(threadId: string): string | null;
  /** The person this turn acts for (the conversation's latest turn when none is named), or null. */
  requester(threadId: string, generation?: string): string | null;
  botOf(threadId: string): { id: string } | undefined;
  /** Whether this person's own connections serve this bot now: the server can hold them, the person is active and talks to
   * the bot, and it is their own or one they released (server/host/team-connections-host.ts). */
  serves(person: string, botId: string): boolean;
  /** Whether this server may hold a person's credential at all (server/personal-connections.ts). */
  available(): boolean;
}

export function createPersonGithub(deps: PersonGithubDeps) {
  return {
    /** Whose sign-in git may use right now in this conversation, or null. */
    actingFor(threadId: string, generation?: string): string | null {
      const person = threadId ? deps.ownerOf(threadId) : null;
      if (!person || !deps.available() || deps.requester(threadId, generation) !== person) return null;
      const bot = deps.botOf(threadId);
      return bot && deps.serves(person, bot.id) ? person : null;
    },
  };
}

export type PersonGithub = ReturnType<typeof createPersonGithub>;
