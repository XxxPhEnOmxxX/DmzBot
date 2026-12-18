// `dmzbot team apply|export --as EMAIL` in server mode (2026-12-17-42): as inside the container, on behalf of a person,
// by the operator credential; never by a script token, and never from outside the container's own channel.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../../scripts/control-dmz.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { serverModeEnvironment } from "../testing/fixture-fetch.ts";
import { seedFixturePerson } from "../testing/server-fixture.ts";
import { openIdentityDb } from "./db.ts";
import { endOperatorCredential, issueOperatorCredential } from "./operator-credentials.ts";

const ENTRY = join(import.meta.dirname, "..", "dmzbot.ts");
const OWNER = "owner@acme.test";

interface Ran { code: number | null; stdout: string; stderr: string }

let session: VerificationServer;
let dir: string;

/** The command as `docker compose exec dmz dmzbot ...` runs it: server mode, the data folder, the container's own port, no token. */
function team(args: string[], as: string | null = OWNER, extra: NodeJS.ProcessEnv = {}): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const argv = [ENTRY, "team", ...args, ...(as ? ["--as", as] : [])];
    const child = spawn(process.execPath, ["--experimental-strip-types", ...argv], {
      env: { ...process.env, DMZBOT_TOKEN: "", DMZBOT_URL: "", DMZ_PORT: new URL(session.info.url).port, DMZ_DATA_DIR: session.info.dataDir, ...serverModeEnvironment(process.env), ...extra },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`team ${args.join(" ")} did not finish: ${stderr}`)); }, 60_000);
    child.on("error", reject);
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}

const identity = <T>(read: (db: ReturnType<typeof openIdentityDb>) => T): T => {
  const db = openIdentityDb(session.info.dataDir);
  try { return read(db); } finally { db.close(); }
};
const auditEvents = () => identity((db) => db.prepare("SELECT event, actor, details FROM audit WHERE event LIKE 'team.%' ORDER BY seq").all() as { event: string; actor: string; details: string }[]);
const bots = async () => (await (await fetch(`${session.info.url}/api/bots?messages=0`, { headers: { authorization: `Bearer ${session.auth!.token}` } })).json() as any).bots as any[];
const file = (name: string, text: string) => { const path = join(dir, name); writeFileSync(path, text); return path; };
const LEAD = "version: 1\nbots:\n  - name: Container Lead\n    soul: Keeps the team file honest.\n";

beforeAll(async () => {
  session = await launchVerificationServer({ ...process.env, DMZ_TEST_PORTS: "19950-19974" }, undefined, undefined, undefined, { scripted: true }, [], undefined, undefined, undefined, { serverMode: true });
  dir = mkdtempSync(join(tmpdir(), "dmz-team-container-"));
}, 60_000);

afterAll(async () => {
  await session?.close();
  if (dir) await removeTempDir(dir);
});

describe("team apply and team export, inside the container", () => {
  it("checks, applies and exports for a person who manages bots, and leaves the lines in the audit", async () => {
    const path = file("lead.yaml", LEAD);
    const plan = await team(["apply", path, "--dry-run"]);
    expect(plan.code, plan.stderr).toBe(0);
    expect(plan.stdout).toContain('bot "Container Lead": create');
    expect(auditEvents()).toEqual([]);

    const applied = await team(["apply", path]);
    expect(applied.code, applied.stderr).toBe(0);
    expect(applied.stdout).toContain("Applied: 1 created");
    expect((await bots()).some((bot) => bot.name === "Container Lead")).toBe(true);

    const out = join(dir, "export.yaml");
    const exported = await team(["export", "--out", out]);
    expect(exported.code, exported.stderr).toBe(0);
    expect(readFileSync(out, "utf8")).toContain("name: Container Lead");

    const lines = auditEvents();
    expect(lines.map((line) => line.event)).toEqual(["team.applied", "team.exported"]);
    for (const line of lines) {
      expect(JSON.parse(line.details)).toMatchObject({ via: "container" });
      expect(line.details).not.toMatch(/dmzo_|Keeps the team file honest/);
    }
    expect(JSON.parse(lines[0]!.details)).toMatchObject({ created: 1, changed: 0, deleted: 0 });
  }, 120_000);

  it("reads the team file from the standard input with -", async () => {
    const child = spawn(process.execPath, ["--experimental-strip-types", ENTRY, "team", "apply", "-", "--check", "--as", OWNER], {
      env: { ...process.env, DMZBOT_TOKEN: "", DMZBOT_URL: "", DMZ_PORT: new URL(session.info.url).port, DMZ_DATA_DIR: session.info.dataDir, ...serverModeEnvironment(process.env) },
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdin.end(LEAD);
    const code = await new Promise((resolve) => child.on("close", resolve));
    expect(code).toBe(0);
  }, 60_000);

  it("asks for --as, and says how", async () => {
    const ran = await team(["apply", file("lead2.yaml", LEAD), "--check"], null);
    expect(ran.code).toBe(2);
    expect(ran.stderr).toContain("--as EMAIL");
    expect(ran.stderr).toContain("docker compose exec dmz dmzbot team apply FILE --as");
  });

  it("refuses an unknown person, a suspended one and one who does not manage bots, and writes nothing", async () => {
    const before = JSON.stringify((await bots()).map((bot) => bot.name).sort());
    const member = seedFixturePerson(session.info.dataDir, session.info.url, { profile: "member", email: "member@acme.test" });
    const gone = seedFixturePerson(session.info.dataDir, session.info.url, { profile: "admin", email: "gone@acme.test" });
    identity((db) => db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(gone.person.id));
    const path = file("another.yaml", "version: 1\nbots:\n  - name: Should Not Exist\n    soul: Never created.\n");
    for (const [email, message] of [["nobody@acme.test", "is not an active person"], [gone.person.email, "is not an active person"], [member.person.email, "does not hold bots.manage"]] as const) {
      const ran = await team(["apply", path], email);
      expect(ran.code, email).toBe(5);
      expect(ran.stderr, email).toContain(message);
    }
    expect(JSON.stringify((await bots()).map((bot) => bot.name).sort())).toBe(before);
  }, 120_000);

  it("refuses an engines block before writing anything to a person without providers.manage", async () => {
    const manager = seedFixturePerson(session.info.dataDir, session.info.url, { permissions: ["bots.manage", "bots.create"], email: "bots-only@acme.test" });
    const path = file("engines.yaml", `${LEAD}engines:\n  openai: { key: { env: SYNTHETIC_KEY } }\n`.replace("Container Lead", "Engines Lead"));
    const ran = await team(["apply", path], manager.person.email, { SYNTHETIC_KEY: "sk-synthetic-not-a-key" });
    expect(ran.code).toBe(5);
    expect(ran.stderr).toContain("providers.manage");
    expect((await bots()).some((bot) => bot.name === "Engines Lead")).toBe(false);
  }, 60_000);

  it("asks only for what the plan writes: a person without bots.create updates a bot, but cannot add one", async () => {
    const updater = seedFixturePerson(session.info.dataDir, session.info.url, { permissions: ["bots.manage"], email: "updater@acme.test" });
    const update = file("update.yaml", "version: 1\nbots:\n  - name: Container Lead\n    title: Updated by a person without bots.create\n");
    const updated = await team(["apply", update], updater.person.email);
    expect(updated.code, `${updated.stdout}\n${updated.stderr}`).toBe(0);
    expect((await bots()).find((bot) => bot.name === "Container Lead")?.title).toBe("Updated by a person without bots.create");

    const adds = file("adds.yaml", "version: 1\nbots:\n  - name: Container Lead\n    title: Updated by a person without bots.create\n  - name: Blocked New\n    soul: Never created.\n");
    for (const extra of [[], ["--check"]]) {
      const refused = await team(["apply", adds, ...extra], updater.person.email);
      expect(refused.code, extra.join(" ")).toBe(5);
      expect(refused.stderr).toContain("does not hold bots.create");
    }
    expect((await bots()).some((bot) => bot.name === "Blocked New")).toBe(false);
  }, 120_000);

  it("refuses before writing a file that would change a bot's trust for a person without bots.trust", async () => {
    const manager = seedFixturePerson(session.info.dataDir, session.info.url, { permissions: ["bots.manage", "bots.create"], email: "no-trust@acme.test" });
    const before = JSON.stringify((await bots()).map((bot) => [bot.name, bot.cwd, bot.title]).sort());
    const folder = join(dir, "lead-folder");
    mkdirSync(folder, { recursive: true });
    const path = file("trust.yaml", `version: 1\nbots:\n  - name: Trust New\n    soul: Never created.\n  - name: Container Lead\n    title: Must not change\n    cwd: ${folder}\n`);
    for (const extra of [[], ["--check"]]) {
      const ran = await team(["apply", path, ...extra], manager.person.email);
      expect(ran.code, `${ran.stdout}\n${ran.stderr}`).toBe(5);
      expect(ran.stderr).toContain("does not hold bots.trust");
    }
    expect(JSON.stringify((await bots()).map((bot) => [bot.name, bot.cwd, bot.title]).sort())).toBe(before);
    expect((await bots()).some((bot) => bot.name === "Trust New")).toBe(false);
    // The owner holds bots.trust, so the same file goes through.
    const owner = await team(["apply", path]);
    expect(owner.code, `${owner.stdout}\n${owner.stderr}`).toBe(0);
    expect((await bots()).find((bot) => bot.name === "Container Lead")?.cwd).toBe(folder);
  }, 120_000);

  it("is refused outside the container, without touching the network", async () => {
    const ran = await new Promise<Ran>((resolve) => {
      const child = spawn(process.execPath, ["--experimental-strip-types", ENTRY, "team", "apply", file("lead3.yaml", LEAD), "--as", OWNER], {
        env: { ...process.env, DMZ_MODE: "", DMZ_DATA_DIR: join(dir, "elsewhere"), DMZ_PORT: "1", DMZBOT_TOKEN: "", DMZBOT_URL: "" }, stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = ""; let stderr = "";
      child.stdout.on("data", (chunk) => { stdout += chunk; }); child.stderr.on("data", (chunk) => { stderr += chunk; });
      child.on("close", (code) => resolve({ code, stdout, stderr }));
    });
    expect(ran.code).toBe(5);
    expect(ran.stderr).toContain("runs only inside the server container");
    expect(ran.stderr).not.toContain("token create");
  });
});

describe("the operator credential and the script token", () => {
  const url = (path: string) => `${session.info.url}${path}`;
  const sections = (authorization: string) => fetch(url("/api/sidebar-sections"), { headers: { authorization } });

  it("a script token, the owner's included, still gets 403 where bots.manage is needed", async () => {
    expect((await sections(`Bearer ${session.auth!.token}`)).status).toBe(403);
  });

  it("the credential works once on the container's own port, and is refused when ended, expired or made for nobody", async () => {
    const issued = identity((db) => issueOperatorCredential(db, { email: OWNER, needs: ["bots.manage"] }));
    if (issued.status !== "ok") throw new Error(issued.status);
    expect((await sections(`Bearer ${issued.credential}`)).status).toBe(200);
    // It makes no token and passes no route that asks for a recent sign-in.
    const token = await fetch(url("/api/identity/me/tokens"), { method: "POST", headers: { authorization: `Bearer ${issued.credential}`, "content-type": "application/json" }, body: JSON.stringify({ name: "x", days: 30, permissions: [] }) });
    expect([401, 403]).toContain(token.status);
    identity((db) => endOperatorCredential(db, issued.credential));
    expect((await sections(`Bearer ${issued.credential}`)).status).toBe(401);

    const old = identity((db) => issueOperatorCredential(db, { email: OWNER, needs: ["bots.manage"] }, Date.now() - 11 * 60_000));
    if (old.status !== "ok") throw new Error(old.status);
    expect((await sections(`Bearer ${old.credential}`)).status).toBe(401);
    expect((await sections("Bearer dmzo_never-issued")).status).toBe(401);
  });

  it("is refused through the reverse proxy's headers even when valid", async () => {
    const issued = identity((db) => issueOperatorCredential(db, { email: OWNER, needs: ["bots.manage"] }));
    if (issued.status !== "ok") throw new Error(issued.status);
    const proxied = await fetch(url("/api/sidebar-sections"), { headers: { authorization: `Bearer ${issued.credential}`, "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" } });
    expect(proxied.status).toBe(401);
    identity((db) => endOperatorCredential(db, issued.credential));
  });
});
