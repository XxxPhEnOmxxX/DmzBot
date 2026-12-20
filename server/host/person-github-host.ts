// The server's GitHub sign-in (2026-12-17-21, PR 4): each person has their own, a token is handed only to a turn that
// acts for them (person-github.ts), and whoever is deactivated is forgotten, sign-in under way included.
import { provideGitActor } from "../github/git-access.ts";
import { createGithubSignIn, type GithubSignIn, type GithubSignInDeps } from "../github/sign-in.ts";
import { provideGithubSignIn } from "../github/token.ts";
import { personKeyOf } from "../person-key.ts";
import { createPersonGithub, type PersonGithubDeps } from "./person-github.ts";

export function createGithubHost({ signIn: deps, turns, people }: {
  signIn: GithubSignInDeps;
  turns: PersonGithubDeps;
  /** The directory, by person id and by person key. */
  people?: { onPersonChanged(listener: (personIds: string[]) => void): unknown; isActive(person: string): boolean };
}): GithubSignIn {
  const signIn = createGithubSignIn(deps);
  provideGithubSignIn(signIn);
  // A code still waiting to be entered on github.com would otherwise write their sign-in back after they left.
  people?.onPersonChanged((ids) => {
    for (const key of ids.map(personKeyOf)) if (!people.isActive(key)) signIn.forgetPerson(key);
  });
  const github = createPersonGithub(turns);
  provideGitActor((threadId) => (threadId ? github.actingFor(threadId) : null));
  return signIn;
}
