// Which GitHub sign-in a bot's git uses, and what a boxed spawn gets for it. In local mode it is the server's one
// ("owner"). In server mode the host registers who a conversation is private to (cloud-team-host.ts): git is set up for
// that person's own sign-in, a room's, the team's or a shared conversation gets none, and so does a process the bot's
// conversations share. Each request then asks again whom the turn acts for (server/host/person-github.ts): anyone else,
// a routine or a webhook gets no token. With no sign-in for that audience a spawn gets nothing at all: no grant, no env.
import { GITHUB_GRANT, githubGrant } from "../bot-box/broker-github.ts";
import type { BrokerGrant } from "../bot-box/broker.ts";
import { boxGitEnv } from "./git-env.ts";
import { conversationRepos } from "./git-repos.ts";
import { githubSignedIn, githubToken, reportGithubAuthFailure } from "./token.ts";

let memberOf: ((threadId: string) => string | null) | null = null;

/** On a Team Cloud: the person a conversation is private to, or null. Null takes it away (off a team). */
export function provideGitAudience(resolver: ((threadId: string) => string | null) | null): void {
  memberOf = resolver;
}

let actorOf: ((threadId: string) => string | null) | null = null;

/** In server mode: the person the conversation's turn acts for right now, or null. */
export function provideGitActor(resolver: ((threadId: string) => string | null) | null): void {
  actorOf = resolver;
}

/** Whose token a git request from `threadId` may use now: in server mode the conversation's person, only while its turn
 * acts for them; nobody until the server says who that is. */
export function gitActor(threadId: string | null): string | null {
  const person = gitAudience(threadId);
  if (!memberOf || !person || !threadId) return person;
  try {
    return actorOf?.(threadId) === person ? person : null;
  } catch {
    return null;
  }
}

/** Whose sign-in git in `threadId` is set up for (null: a process several conversations share), or null for none. */
export function gitAudience(threadId: string | null): string | null {
  if (!memberOf) return "owner";
  if (!threadId) return null;
  try {
    return memberOf(threadId);
  } catch {
    return null;
  }
}

/** In server mode, whether this conversation's git carries a person's sign-in. Part of what a kept engine process is
 * started again on, so connecting or disconnecting takes effect on the next turn; and such a conversation never shares a
 * process, since a request there names no conversation and gets no GitHub at all. */
export function gitCarriesSignIn(threadId: string): boolean {
  const person = memberOf ? gitAudience(threadId) : null;
  return person !== null && githubSignedIn(person);
}

/** What the broker asks on each request of a running process: in server mode nothing once the person disconnected, even
 * while a token it just used is still held. */
export function gitTokenAudience(threadId: string | null): string | null {
  const who = gitActor(threadId);
  return who && (!memberOf || githubSignedIn(who)) ? who : null;
}

let processes = 0;

/** The github grant and git env for one boxed spawn, or null when its audience has no sign-in. The audience is asked
 * again on every request, so a conversation shared later stops getting the member's token at once. `folders`: where the
 * spawn works (its conversation's folder, a project folder), whose clones it may push to. */
export function boxGithubGit(threadId: string | null, folders: readonly string[]): { grant: BrokerGrant; env(input: { port: number; token: string }): Record<string, string> } | null {
  const audience = gitAudience(threadId);
  if (!audience || !githubSignedIn(audience)) return null;
  const repos = conversationRepos(threadId ? `thread:${threadId}` : `process:${++processes}`, folders);
  return {
    grant: githubGrant({ audience: () => gitTokenAudience(threadId), token: (who) => githubToken(who), reportAuthFailure: (who) => reportGithubAuthFailure(who), mayPush: repos.mayPush, fetched: repos.fetched }),
    env: boxGitEnv,
  };
}

export { GITHUB_GRANT };
