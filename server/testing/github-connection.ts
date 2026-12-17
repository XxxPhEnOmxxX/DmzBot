// A conversation's person connecting and disconnecting their own GitHub, as the drivers see it (server mode).
import { provideGitAudience } from "../github/git-access.ts";
import { provideGithubSignIn } from "../github/token.ts";

/** `set(true)`: connected. `clear()` puts the server back to having no sign-in at all. */
export function githubConnection() {
  let connected = false;
  provideGithubSignIn({ signedIn: () => connected, token: async () => null, reportAuthFailure: () => {} });
  provideGitAudience(() => `p_${"a".repeat(22)}`);
  return {
    set(value: boolean) { connected = value; },
    clear() { provideGitAudience(null); provideGithubSignIn(null); },
  };
}
