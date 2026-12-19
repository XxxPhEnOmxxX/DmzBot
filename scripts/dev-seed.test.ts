// pnpm dev:seed: the sessions it writes are ones the server's own gate admits, as the owner and as an everyday person.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { openIdentityDb } from "../server/identity/db.ts";
import { createIdentityGate } from "../server/identity/sessions.ts";
import { isAdministrative } from "../shared/identity/permissions.ts";
import { readDevSession } from "./dev-proxy.ts";
import { DEV_PUBLIC_URL, seedDevSession } from "./dev-seed.ts";

/** The permissions the server's own gate gives the cookie's session; null when it admits none. */
const sessionOf = (dataDir: string, cookie: string) => {
  const db = openIdentityDb(dataDir);
  try {
    const seen = createIdentityGate(db).session(cookie.slice(cookie.indexOf("=") + 1));
    return seen && [...seen.principal.permissions];
  } finally {
    db.close();
  }
};

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Runs a dev command as its package.json script does, in a throwaway home, with or without DMZ_DATA_DIR. */
const run = (script: string, args: string[], dataDir?: string) => {
  const home = mkdtempSync(join(tmpdir(), "dmz-dev-home-"));
  // VITEST stays: a run that does reach the data folder then still refuses the real home's (server/data-dir.ts).
  const env: Record<string, string | undefined> = { ...process.env, HOME: home, USERPROFILE: home, DMZ_PORT: "19731" };
  delete env.DMZ_DATA_DIR;
  if (dataDir) env.DMZ_DATA_DIR = dataDir;
  const child = spawnSync(process.execPath, ["--experimental-strip-types", script, ...args], { cwd: ROOT, env, encoding: "utf8", timeout: 20_000 });
  return { status: child.status, stderr: child.stderr, homeFolder: existsSync(join(home, ".dmzbot")) };
};

describe("server mode in development needs a data folder of its own", () => {
  // Server mode converts the folder it opens, and ~/.dmzbot would not go back to local mode.
  it.each([
    ["pnpm dev:server --server-mode", "server/dev-server.ts", ["--server-mode"]],
    ["pnpm dev:server", "server/dev-server.ts", []],
    ["pnpm dev:seed", "scripts/dev-seed.ts", []],
  ])("%s refuses to start without DMZ_DATA_DIR, naming it", (_name, script, args) => {
    const refused = run(script, args);
    expect(refused.status, refused.stderr).toBe(1);
    expect(refused.stderr).toMatch(/DMZ_DATA_DIR/);
    expect(refused.stderr).toMatch(/would not go back to local mode/);
    expect(refused.homeFolder).toBe(false);
  }, 30_000);

  it("pnpm dev:seed seeds the folder DMZ_DATA_DIR names", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-dev-seed-"));
    const seeded = run("scripts/dev-seed.ts", [], dataDir);
    expect(seeded.status, seeded.stderr).toBe(0);
    expect(readDevSession(dataDir, {})).toMatchObject({ email: "owner@acme.test" });
    expect(seeded.homeFolder).toBe(false);
  }, 30_000);
});

describe("pnpm dev:seed", () => {
  it("leaves the owner's and the person's sessions for the dev proxy", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-dev-seed-"));
    seedDevSession(dataDir);
    const owner = readDevSession(dataDir, {})!;
    const member = readDevSession(dataDir, { DMZ_DEV_AS: "member" })!;
    expect(owner).toMatchObject({ publicUrl: DEV_PUBLIC_URL, email: "owner@acme.test" });
    expect(member).toMatchObject({ publicUrl: DEV_PUBLIC_URL, email: "ana@acme.test" });
    const ownerSeen = sessionOf(dataDir, owner.cookie);
    const memberSeen = sessionOf(dataDir, member.cookie);
    expect(ownerSeen?.some(isAdministrative)).toBe(true);
    expect(memberSeen?.length).toBeGreaterThan(0);
    expect(memberSeen?.some(isAdministrative)).toBe(false);
  });

  it("run again, gives the same people fresh sessions and no new profile", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-dev-seed-"));
    seedDevSession(dataDir);
    const first = readDevSession(dataDir, { DMZ_DEV_AS: "member" })!;
    const count = () => {
      const db = openIdentityDb(dataDir);
      try {
        return {
          people: (db.prepare("SELECT COUNT(*) AS n FROM people").get() as { n: number }).n,
          profiles: (db.prepare("SELECT COUNT(*) AS n FROM profiles").get() as { n: number }).n,
        };
      } finally {
        db.close();
      }
    };
    const before = count();
    seedDevSession(dataDir);
    const again = readDevSession(dataDir, { DMZ_DEV_AS: "member" })!;
    expect(again.cookie).not.toBe(first.cookie);
    expect(count()).toEqual(before);
  });
});
