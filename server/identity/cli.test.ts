// Every address here is made up for the test.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { runIdentityCli } from "./cli.ts";
import { openIdentityDb } from "./db.ts";
import { checkLink, consumeLink } from "./links.ts";
import { findOwner, findPerson } from "./people.ts";
import { createSession, endSession, isSessionLive } from "./sessions.ts";
import { activePerson } from "./test-fixtures.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const URL_BASE = "https://dmz.example.test";
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-owner-")); });
afterEach(async () => { await removeTempDir(dir); });

function run(argv: string[], env: NodeJS.ProcessEnv = { DMZ_MODE: "server", DMZ_PUBLIC_URL: URL_BASE }) {
  const out: string[] = [];
  const err: string[] = [];
  const code = runIdentityCli([...argv, "--data-dir", dir], { env, log: (line) => out.push(line), error: (line) => err.push(line) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}
const tokenIn = (text: string, path: string) => new RegExp(`${URL_BASE}/${path}#([\\w-]+)`).exec(text)?.[1] ?? "";
function withDb<T>(fn: (db: ReturnType<typeof openIdentityDb>) => T): T {
  const db = openIdentityDb(dir);
  try { return fn(db); } finally { db.close(); }
}
const create = () => run(["owner", "create", "--email", "owner@example.test"]);
/** As the setup page will leave the owner. */
const activate = () => withDb((db) => db.prepare("UPDATE people SET state = 'active' WHERE role = 'owner'").run());

describe("owner and audit commands", () => {
  it.each([["owner", "create", "--email", "o@example.test"], ["owner", "recover"], ["identity", "audit", "verify"], ["identity", "sessions", "revoke", "--all"]])(
    "%s %s refuses without the server's https address, and creates no database", (...argv) => {
      const result = run(argv, {});
      expect(result.code).toBe(1);
      expect(result.err).toContain("DMZ_PUBLIC_URL");
      expect(existsSync(join(dir, "identity.db"))).toBe(false);
    });

  it.each([{ DMZ_MODE: "local" }, { DMZ_DESKTOP_PARENT: "1" }, { DMZ_LOOPBACK_TRUST: "service" }])(
    "refuses the retired variables %j by name, and creates no database", (retired) => {
      const result = run(["owner", "recover"], { DMZ_PUBLIC_URL: URL_BASE, ...retired });
      expect(result.code).toBe(1);
      expect(result.err).toContain(Object.keys(retired)[0]);
      expect(existsSync(join(dir, "identity.db"))).toBe(false);
    });

  it("prints a setup link for one hour, only to the command's output", () => {
    const quiet = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    const result = create();
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    const token = tokenIn(result.out, "configurar");
    expect(token).toHaveLength(43);
    const hash = createHash("sha256").update(token).digest("hex");
    withDb((db) => {
      expect(findPerson(db, "owner@example.test")).toMatchObject({ profileId: "owner", state: "invited" });
      const link = checkLink(db, token, "setup", Date.now())!;
      expect(link.expiresAt - Date.now()).toBeGreaterThan(59 * 60_000);
      expect(link.expiresAt - Date.now()).toBeLessThanOrEqual(3_600_000);
      const audit = JSON.stringify(db.prepare("SELECT * FROM audit").all());
      expect(audit).not.toContain(token);
      expect(audit).not.toContain(hash);
      expect(audit).not.toContain("owner@");
    });
    for (const spy of quiet) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(token);
      spy.mockRestore();
    }
  });

  it("invalidates the previous link on a second run, and follows a corrected address", () => {
    const first = tokenIn(create().out, "configurar");
    const second = tokenIn(run(["owner", "create", "--email", "right@example.test"]).out, "configurar");
    withDb((db) => {
      expect(consumeLink(db, first, "setup", Date.now())).toBeNull();
      expect(checkLink(db, second, "setup", Date.now())).not.toBeNull();
      expect(findPerson(db, "right@example.test")?.profileId).toBe("owner");
      expect(findPerson(db, "owner@example.test")).toBeNull();
    });
  });

  it("promotes an imported account, and gives it its role back if the owner's address changes", () => {
    withDb((db) => db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES ('p1', 'owner@example.test', '', 'member', 'invited', 1, 1)").run());
    create();
    withDb((db) => expect(findPerson(db, "owner@example.test")).toMatchObject({ id: "p1", profileId: "owner" }));
    run(["owner", "create", "--email", "right@example.test"]);
    withDb((db) => expect(findPerson(db, "owner@example.test")).toMatchObject({ profileId: "member", state: "invited" }));
  });

  it("refuses when there is already an owner", () => {
    create();
    activate();
    const result = run(["owner", "create", "--email", "second@example.test"]);
    expect(result.code).toBe(1);
    expect(result.out).toBe("");
    expect(result.err).toContain("already has an owner");
    withDb((db) => expect(findPerson(db, "second@example.test")).toBeNull());
  });

  it("gives the owner a one-hour reset link", () => {
    expect(run(["owner", "recover"]).code).toBe(1);
    expect(existsSync(join(dir, "identity.db"))).toBe(false);
    create();
    expect(run(["owner", "recover"]).err).toContain("owner create");
    activate();
    const result = run(["owner", "recover"]);
    expect(result.code).toBe(0);
    const token = tokenIn(result.out, "redefinir");
    withDb((db) => {
      const link = checkLink(db, token, "reset", Date.now())!;
      expect(link.expiresAt - Date.now()).toBeGreaterThan(59 * 60_000);
    });
  });

  it("ends every live session after a restore, and says so in the audit once per person", () => {
    expect(run(["identity", "sessions", "revoke", "--all"]).code).toBe(1);
    expect(existsSync(join(dir, "identity.db"))).toBe(false);
    create();
    activate();
    const sessions = withDb((db) => {
      const ana = activePerson(db, "ana@example.test", "member");
      const owner = findOwner(db)!;
      const ended = createSession(db, { person: ana, deviceId: null, verified: true });
      endSession(db, ended.id, "session_expired");
      return { ana, owner, live: [createSession(db, { person: owner, deviceId: null, verified: true }), createSession(db, { person: ana, deviceId: null, verified: true }), createSession(db, { person: ana, deviceId: null, verified: false })], ended };
    });

    const result = run(["identity", "sessions", "revoke", "--all"]);

    expect(result).toMatchObject({ code: 0, err: "" });
    expect(result.out).toContain("Ended 3 sessions of 2 people");
    withDb((db) => {
      for (const session of sessions.live) expect(isSessionLive(db, session.id)).toBe(false);
      const ended = db.prepare("SELECT id, end_reason AS reason FROM sessions ORDER BY id").all() as { id: string; reason: string }[];
      expect(ended.find((row) => row.id === sessions.ended.id)?.reason, "one already ended keeps its reason").toBe("session_expired");
      expect(ended.filter((row) => row.reason === "session_revoked")).toHaveLength(3);
      const lines = db.prepare("SELECT actor, target FROM audit WHERE event = 'sessions.ended' ORDER BY seq").all() as { actor: string; target: string }[];
      expect(lines.map((line) => line.actor)).toEqual(["cli", "cli"]);
      expect(lines.map((line) => line.target).sort()).toEqual([sessions.owner.id, sessions.ana.id].sort());
    });
    expect(run(["identity", "audit", "verify"]).code).toBe(0);
    expect(run(["identity", "sessions", "revoke", "--all"]).out).toContain("Ended 0 sessions");
  });

  it("verifies the audit chain, and fails on a tampered one", () => {
    expect(run(["identity", "audit", "verify"]).code).toBe(1);
    expect(existsSync(join(dir, "identity.db"))).toBe(false);
    create();
    expect(run(["identity", "audit", "verify"])).toMatchObject({ code: 0 });
    withDb((db) => db.prepare("UPDATE audit SET actor = 'someone' WHERE seq = 1").run());
    const result = run(["identity", "audit", "verify"]);
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("line 1");
  });

  it.each([["owner"], ["owner", "create"], ["owner", "create", "--email", "nonsense"], ["identity", "audit"], ["owner", "recover", "--what"],
    ["identity", "sessions", "revoke"], ["identity", "sessions", "revoke", "--all", "--email", "o@example.test"], ["owner", "recover", "--all"]])(
    "explains a wrong command %s %s", (...argv) => {
      expect(run(argv).code).toBe(2);
    });

  it("works from the command line while the running server holds the database", async () => {
    const server = openIdentityDb(dir);
    server.exec("BEGIN IMMEDIATE");
    const child = spawn(process.execPath, [join(ROOT, "server", "dmzbot.ts"), "owner", "create", "--email", "owner@example.test", "--data-dir", dir], {
      cwd: ROOT,
      env: { ...process.env, DMZ_MODE: "server", DMZ_PUBLIC_URL: URL_BASE },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    const exit = new Promise<number | null>((resolve) => child.on("close", resolve));
    // The command waits for the server's write to end instead of failing.
    setTimeout(() => server.exec("COMMIT"), 2_000);
    const code = await exit;
    server.close();
    expect(err).not.toContain("locked");
    expect(code).toBe(0);
    expect(tokenIn(out, "configurar")).toHaveLength(43);
  }, 60_000);
});
