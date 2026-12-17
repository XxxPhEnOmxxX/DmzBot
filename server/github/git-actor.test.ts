// The sign-in a git request may use now, apart from who git was set up for (2026-12-17-21): in server mode the person of
// the conversation only while the turn acts for them, asked on every request.
import { afterEach, describe, expect, it } from "vitest";

import { boxGithubGit, gitActor, provideGitActor, provideGitAudience } from "./git-access.ts";
import { provideGithubSignIn } from "./token.ts";

const ANA = `p_${"a".repeat(22)}`;

afterEach(() => {
  provideGitAudience(null);
  provideGitActor(null);
  provideGithubSignIn(null);
});

describe("whose sign-in a git request uses", () => {
  it("is nobody's until the server says who the turn acts for", () => {
    provideGitAudience(() => ANA);
    expect(gitActor("ana-chat")).toBeNull();
  });

  it("is the conversation's person only while the turn acts for them, asked each time", () => {
    provideGitAudience((threadId) => (threadId === "ana-chat" ? ANA : null));
    let acting: string | null = ANA;
    provideGitActor(() => acting);
    expect(gitActor("ana-chat")).toBe(ANA);
    expect(gitActor("room")).toBeNull();
    expect(gitActor(null)).toBeNull();
    provideGitActor(() => `p_${"b".repeat(22)}`);
    expect(gitActor("ana-chat")).toBeNull();
    provideGitActor(() => acting);
    provideGithubSignIn({ signedIn: () => true, token: async () => "unused", reportAuthFailure: () => {} });
    const git = boxGithubGit("ana-chat", [])!;
    expect(git.grant).toBeDefined();
    acting = null;
    expect(gitActor("ana-chat")).toBeNull();
  });

  it("is the server's one in local mode", () => {
    expect(gitActor("any")).toBe("owner");
    expect(gitActor(null)).toBe("owner");
  });
});
