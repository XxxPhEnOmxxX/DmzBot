// Each person's own GitHub sign-in in server mode (2026-12-17-21): where it is kept, that only they reach it, and that it
// goes away whole. No call to GitHub: its answer is a double.
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GhTools } from "./gh-cli.ts";
import { createGithubSignIn } from "./sign-in.ts";

const ANA = `p_${"a".repeat(22)}`, BRUNO = `p_${"b".repeat(22)}`;
// Assembled here, never written out whole: it only has to look like a GitHub token.
const PASTED = ["github", "pat", "11FIXTURE0", "x".repeat(40)].join("_");

const tools: GhTools = {
  personal: () => "/usr/bin/gh", version: async () => [2, 103, 3], pinnedReady: () => null, pinnedOnDisk: () => false,
  install: async () => { throw new Error("no download in a test"); }, spawn: () => { throw new Error("no gh in a test"); },
  run: async () => ({ code: 0, stdout: "gho_the_hosts_own_sign_in_000000000000\n", stderr: "" }), windowsGhCredentials: async () => [],
};

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "dmz-github-person-")); });
afterEach(() => { rmSync(dataDir, { recursive: true, force: true }); });

function setup() {
  const vault = { githubToken: vi.fn(() => null), setGithubToken: vi.fn() };
  const remembered: string[] = [];
  const signIn = createGithubSignIn({
    dataDir, team: true, vault, tools, remember: (token) => remembered.push(token),
    fetchImpl: (async () => new Response(JSON.stringify({ login: "ana-fixture" }), { status: 200 })) as typeof fetch,
  });
  const file = join(dataDir, "people-connections", "github", ANA, "token.json");
  return { signIn, vault, remembered, file };
}

describe("a person's GitHub sign-in in server mode", () => {
  it("is kept in their own folder of people-connections, readable by the server's user alone", async () => {
    const { signIn, vault, remembered, file } = setup();
    const status = await signIn.saveToken(ANA, PASTED);
    expect(status).toMatchObject({ state: "signed-in", login: "ana-fixture" });
    expect(JSON.stringify(status)).not.toContain(PASTED);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(join(file, "..")).mode & 0o777).toBe(0o700);
    expect(readFileSync(file, "utf8")).toContain(PASTED);
    expect(vault.setGithubToken).not.toHaveBeenCalled();
    expect(remembered).toContain(PASTED);
    expect(await signIn.token(ANA)).toBe(PASTED);
  });

  it("serves nobody else: not another person, the server's own name, or the host's gh", async () => {
    const { signIn } = setup();
    await signIn.saveToken(ANA, PASTED);
    for (const other of [BRUNO, "owner", null, undefined]) {
      expect(await signIn.token(other)).toBeNull();
      expect(signIn.signedIn(other)).toBe(false);
    }
    await expect(signIn.status("owner")).rejects.toThrow("Sign in to this server");
  });

  it("goes whole on sign-out and when the person is forgotten", async () => {
    const { signIn, file } = setup();
    await signIn.saveToken(ANA, PASTED);
    await signIn.signOut(ANA);
    expect(existsSync(file)).toBe(false);
    await signIn.saveToken(ANA, PASTED);
    signIn.forgetPerson(ANA);
    expect(existsSync(file)).toBe(false);
    expect(await signIn.token(ANA)).toBeNull();
    expect(signIn.signedIn(ANA)).toBe(false);
  });

  it("never names the token in an error", async () => {
    const { signIn } = setup();
    await expect(signIn.saveToken(BRUNO, "not a token")).rejects.toThrow("Paste a GitHub token");
    await signIn.saveToken(ANA, PASTED);
    rmSync(join(dataDir, "people-connections"), { recursive: true, force: true });
    expect(await signIn.token(ANA)).toBeNull();
  });
});
