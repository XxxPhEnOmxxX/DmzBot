// The server's GitHub sign-in as each mode runs it (2026-12-17-21, PR 4): local mode has the one of the server; server
// mode has each person's own, hands a token only to a turn that acts for them (person-github.ts) and forgets whoever is
// deactivated, sign-in under way included.
import { provideGitActor } from "../github/git-access.ts";
import { createGithubSignIn, type GithubSignIn, type GithubSignInDeps } from "../github/sign-in.ts";
import { provideGithubSignIn } from "../github/token.ts";
import { personKeyOf } from "../person-key.ts";
import { createPersonGithub, type PersonGithubDeps } from "./person-github.ts";

export function createGithubHost({ perPerson, signIn: deps, turns, people }: {
  perPerson: boolean;
  signIn: Omit<GithubSignInDeps, "team">;
  turns: PersonGithubDeps;
  /** Server mode: the directory, by person id and by person key. */
  people?: { onPersonChanged(listener: (personIds: string[]) => void): unknown; isActive(person: string): boolean };
}): GithubSignIn {
  const signIn = createGithubSignIn({ ...deps, team: perPerson });
  provideGithubSignIn(signIn);
  if (perPerson) {
    // A code still waiting to be entered on github.com would otherwise write their sign-in back after they left.
    people?.onPersonChanged((ids) => {
      for (const key of ids.map(personKeyOf)) if (!people.isActive(key)) signIn.forgetPerson(key);
    });
    const github = createPersonGithub(turns);
    provideGitActor((threadId) => (threadId ? github.actingFor(threadId) : null));
  }
  return signIn;
}
