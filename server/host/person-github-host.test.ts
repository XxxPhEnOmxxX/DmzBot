// The server's GitHub (2026-12-17-21): a sign-in saved under the server's own name belongs to nobody's bots, with the
// bot box off too.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { provideGitActor } from "../github/git-access.ts";
import { createGitCredentialRoutes, resetGitCredentials, unboxedGitCredential } from "../github/git-credential.ts";
import type { GhTools } from "../github/gh-cli.ts";
import { githubToken, provideGithubSignIn } from "../github/token.ts";
import { personKeyOf } from "../person-key.ts";
import { createGithubHost } from "./person-github-host.ts";

const SAVED = ["github", "pat", "11FIXTURE0", "z".repeat(40)].join("_");
const tools: GhTools = {
  personal: () => null, version: async () => null, pinnedReady: () => null, pinnedOnDisk: () => false,
  install: async () => { throw new Error("no download in a test"); }, spawn: () => { throw new Error("no gh in a test"); },
  run: async () => ({ code: 1, stdout: "", stderr: "" }), windowsGhCredentials: async () => [],
};

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "dmz-github-host-")); });
afterEach(() => {
  provideGithubSignIn(null);
  provideGitActor(null);
  resetGitCredentials();
  rmSync(dataDir, { recursive: true, force: true });
});

/** A server whose administrator connected GitHub before, under the server's own name, with the box off. */
function start() {
  const folder = join(dataDir, "github", "owner");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "token.json"), JSON.stringify({ token: SAVED, login: "admin-fixture" }));
  createGithubHost({ signIn: { dataDir, tools }, turns: { ownerOf: () => null, requester: () => null, botOf: () => undefined, serves: () => false, available: () => false } });
  createGitCredentialRoutes({ port: 8799, enabled: () => true });
}

describe("the server's GitHub", () => {
  it("gives no bot the sign-in saved for the server, not even an unboxed one", async () => {
    start();
    expect(unboxedGitCredential({})).toBeNull();
    expect(await githubToken("owner")).toBeNull();
    expect(await githubToken(null)).toBeNull();
  });

  it("forgets a person who is deactivated, sign-in file and all", () => {
    let changed: (ids: string[]) => void = () => {};
    const active = new Set([personKeyOf("ana")]);
    createGithubHost({
      signIn: { dataDir, tools },
      turns: { ownerOf: () => null, requester: () => null, botOf: () => undefined, serves: () => false, available: () => false },
      people: { onPersonChanged: (listener) => { changed = listener; }, isActive: (person) => active.has(person) },
    });
    const folder = join(dataDir, "people-connections", "github", personKeyOf("ana"));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "token.json"), "{}");
    changed(["ana"]);
    expect(existsSync(folder)).toBe(true);
    active.clear();
    changed(["ana"]);
    expect(existsSync(folder)).toBe(false);
  });
});
