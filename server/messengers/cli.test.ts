import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { verifyAudit } from "../identity/audit.ts";
import { openIdentityDb } from "../identity/db.ts";
import { createMessengers } from "../identity/messengers.ts";
import { createOrg } from "../identity/org.ts";
import { activePerson } from "../identity/test-fixtures.ts";
import { runMessengersCli } from "./cli.ts";
import { openMessengers } from "./db.ts";
import { createVault } from "./secrets.ts";

const SIGN_OUT = ["sign-out", "--all"], MARK = "ONLY-IN-THE-SESSION";
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-messengers-cli-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function run(argv: string[], env: NodeJS.ProcessEnv = { DMZ_PUBLIC_URL: "https://dmz.example.test" }) {
  const out: string[] = [], err: string[] = [];
  const code = runMessengersCli([...argv, "--data-dir", dir], { env, log: (line) => out.push(line), error: (line) => err.push(line) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}
function within<T>(use: (db: ReturnType<typeof openMessengers>) => T): T {
  const store = openMessengers(dir);
  try { return use(store); } finally { store.close(); }
}
function identity<T>(use: (db: DatabaseSync) => T): T {
  const db = openIdentityDb(dir);
  try { return use(db); } finally { db.close(); }
}
const audited = () => identity((db) => db.prepare("SELECT actor, details FROM audit WHERE event = 'agents.messenger-signed-out' ORDER BY seq").all().map(({ actor, details }) => ({ actor, ...JSON.parse(String(details)) as object })));

/** "paired" keeps a session in parts; "token", a credential someone typed. */
function seed(): string {
  const paired = identity((db) => {
    const admin = activePerson(db, "ana@example.test", "admin"), messengers = createMessengers(db, createOrg(db).read);
    messengers.judgeWith({ bot: () => null, ownBotOf: () => "b_own", gaps: () => ({}) });
    return messengers.add(admin.id, { kind: "simulated", name: "Office 5511900000001", place: { at: "company" }, default: { own: true } }).id;
  });
  within((store) => {
    const vault = createVault(store);
    vault.sessionOf(paired).commit({ write: [{ name: "creds/main", value: Buffer.from(MARK) }, { name: `key/${randomUUID()}`, value: Buffer.from(MARK) }] });
    vault.secretsOf("token").write("token", Buffer.from("typed"));
    vault.cursorOf("token").write("41");
  });
  return paired;
}

describe("the channels signed out after a backup is put back", () => {
  it("lose the session kept in parts, and wait for someone to connect them; the others go on", () => {
    const paired = seed();
    expect(run(SIGN_OUT)).toEqual({ code: 0, out: expect.stringContaining("Signed out 1 channel"), err: "" });
    within((store) => {
      const vault = createVault(store);
      expect(store.db.prepare("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 0 });
      expect([paired, "token"].map(vault.refusalOf)).toEqual(["signed-out", null]);
      expect([vault.secretsOf("token").read("token")?.toString(), vault.cursorOf("token").read()]).toEqual(["typed", "41"]);
    });
    expect(audited(), "Security: a number in the name does not go to the audit").toEqual([{ actor: "cli", channel: "Office …", channelId: paired }]);
    expect(identity(verifyAudit).ok).toBe(true);
    expect(run(SIGN_OUT).out).toContain("Signed out 0 channels");
    expect(audited()).toHaveLength(1);
  });

  it("leave nothing of the session in the files", () => {
    seed();
    const sealed = within(({ db }) => db.prepare("SELECT sealed FROM sessions").all().map((row) => Buffer.from(row.sealed as Uint8Array)));
    expect(sealed).toHaveLength(2);
    run(SIGN_OUT);
    const files = readdirSync(dir).filter((name) => name.startsWith("messengers.db")).map((name) => readFileSync(join(dir, name)));
    for (const part of sealed) expect(files.some((file) => file.includes(part.subarray(-24)))).toBe(false);
  });

  it("keep their session when it could not be written down", () => {
    seed();
    identity((db) => db.exec("CREATE TRIGGER full BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'disk full'); END;"));
    const result = run(SIGN_OUT);
    expect(result).toMatchObject({ code: 1, out: "" });
    expect(result.err).toContain("disk full");
    within(({ db }) => expect(db.prepare("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 2 }));
  });

  it("are none in a backup from before channels, or from before sessions were kept in parts", () => {
    identity(() => {});
    expect(run(SIGN_OUT)).toMatchObject({ code: 0, err: "" });
    expect(existsSync(join(dir, "messengers.db")), "nothing is born of it").toBe(false);
    new DatabaseSync(join(dir, "messengers.db")).exec("CREATE TABLE refusals (channel TEXT PRIMARY KEY, why TEXT NOT NULL, at INTEGER NOT NULL) STRICT; PRAGMA user_version = 2");
    expect(run(SIGN_OUT)).toMatchObject({ code: 0, err: "" });
  });

  it("are not touched when their database cannot be read, which is said", () => {
    seed();
    const file = join(dir, "messengers.db"), damaged = Buffer.from("not a database at all, and long enough to be read as one".repeat(100));
    for (const name of readdirSync(dir).filter((one) => one.startsWith("messengers.db"))) rmSync(join(dir, name));
    writeFileSync(file, damaged);
    expect(run(SIGN_OUT)).toMatchObject({ code: 1, out: "", err: expect.stringContaining("messengers.db") });
    expect(readFileSync(file).equals(damaged)).toBe(true);
  });

  it("refuses without the server's https address, and without an identity database", () => {
    expect(run(SIGN_OUT, {})).toMatchObject({ code: 1, err: expect.stringContaining("DMZ_PUBLIC_URL") });
    expect(run(SIGN_OUT)).toMatchObject({ code: 1, err: expect.stringContaining("identity database") });
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each([[[]], [["sign-out"]], [["--all"]], [["sign-out", "--all", "--what"]], [["sign-out", "one", "--all"]]])("explains a wrong command %j", (argv) => {
    expect(run(argv).code).toBe(2);
  });
});
