import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { openIdentityDb } from "../identity/db.ts";
import { createProfile } from "../identity/profiles.ts";
import { activePerson } from "../identity/test-fixtures.ts";
import { changePerson } from "../identity/people.ts";
import { runHeadless } from "./main.ts";
import type { HeadlessIo } from "./output.ts";
import { neededForApply } from "./team-operator.ts";
import { loadTeamFile } from "./team-file.ts";

type Rec = Record<string, any>;

let dir: string;
let dataDir: string;
let ownerId: string;

const seed = (fn: (db: ReturnType<typeof openIdentityDb>, owner: string) => void) => {
  const db = openIdentityDb(dataDir);
  try { fn(db, ownerId); } finally { db.close(); }
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-team-operator-"));
  dataDir = join(dir, "data");
  mkdirSync(dataDir);
  const db = openIdentityDb(dataDir);
  ownerId = activePerson(db, "owner@example.test", "owner").id;
  activePerson(db, "admin@example.test", "admin");
  activePerson(db, "member@example.test", "member");
  const lean = createProfile(db, ownerId, { name: "Bots only", requiresCode: false, permissions: ["bots.manage", "bots.create"] });
  activePerson(db, "lean@example.test", lean.id);
  db.close();
});
afterEach(async () => { await removeTempDir(dir); });

const env = (extra: Rec = {}) => ({ DMZ_MODE: "server", DMZ_DATA_DIR: dataDir, DMZ_PORT: "8799", DMZ_PUBLIC_URL: "https://dmz.example.test", ...extra });

function capture(stdin = "") {
  const out: string[] = [];
  const err: string[] = [];
  const io: HeadlessIo = { out: (t) => { out.push(t); }, err: (t) => { err.push(t); }, readStdin: async () => stdin };
  return { io, out, err };
}

/** A server that records what it was asked and fails the test if the credential is anywhere a process leaks it. */
function fakeServer(options: { refuse?: number } = {}) {
  const calls: string[] = [];
  const credentials = new Set<string>();
  let leaked: string | undefined;
  const request = async (path: string, init: RequestInit = {}, baseUrl?: string) => {
    const method = init.method ?? "GET";
    calls.push(`${method} ${path} @${baseUrl}`);
    const auth = new Headers(init.headers).get("authorization") ?? "";
    const credential = auth.replace(/^Bearer /, "");
    credentials.add(credential);
    const haystack = [...process.argv, ...Object.values(process.env)].join("\n");
    if (credential.startsWith("dmzo_") && haystack.includes(credential)) leaked = credential;
    if (options.refuse) throw Object.assign(new Error(`DmzBot API error (${options.refuse}): {"error":"forbidden: bots.manage"}`), { status: options.refuse });
    if (path.startsWith("/api/sidebar-sections")) return { sections: [] };
    if (path.startsWith("/api/bots?")) return { bots: [], groups: [] };
    if (path === "/api/bots" && method === "POST") return { bot: { id: "b1", name: "Helper" } };
    return {};
  };
  return { request: request as any, calls, credentials, leaked: () => leaked };
}

const writeFile = (name: string, text: string) => { const path = join(dir, name); writeFileSync(path, text); return path; };
const TEAM = "version: 1\nbots:\n  - name: Helper\n";
const rows = () => {
  const db = openIdentityDb(dataDir);
  try {
    return { credentials: db.prepare("SELECT * FROM operator_credentials").all() as Rec[], audit: db.prepare("SELECT event, details FROM audit WHERE event LIKE 'team.%'").all() as Rec[] };
  } finally { db.close(); }
};

describe("team apply and export in server mode", () => {
  it("needs --as, whichever the verb, and shows the format", async () => {
    const apply = capture();
    expect(await runHeadless(["team", "apply", writeFile("t.yaml", TEAM)], { io: apply.io, env: env(), operator: { dataDir } })).toBe(2);
    expect(apply.err.join("\n")).toContain("team apply needs --as EMAIL, the person it runs on behalf of: docker compose exec dmz dmzbot team apply FILE --as person@company.com");
    const exported = capture();
    expect(await runHeadless(["team", "export", "--out", "-"], { io: exported.io, env: env(), operator: { dataDir } })).toBe(2);
    expect(exported.err.join("\n")).toContain("team export needs --as EMAIL");
    const noOut = capture();
    expect(await runHeadless(["team", "export", "--as", "admin@example.test"], { io: noOut.io, env: env(), operator: { dataDir } })).toBe(2);
    expect(noOut.err.join("\n")).toContain("--out FILE|-");
  });

  it("outside the container never touches the network and says where to run it", async () => {
    const server = fakeServer();
    for (const outside of [{ DMZ_MODE: "" }, { DMZ_DATA_DIR: join(dir, "empty") }]) {
      mkdirSync(join(dir, "empty"), { recursive: true });
      const { io, err } = capture();
      const code = await runHeadless(["team", "apply", writeFile("t.yaml", TEAM), "--as", "admin@example.test"], { io, env: env(outside), request: server.request });
      expect(code).toBe(5);
      expect(err.join("\n")).toContain("team apply runs only inside the server container, on behalf of a person who manages bots: docker compose exec dmz dmzbot team apply FILE --as EMAIL");
    }
    expect(server.calls).toEqual([]);
  });

  it("refuses an unknown or suspended person, and one who lacks a permission, before writing anything", async () => {
    seed((db, owner) => {
      const person = activePerson(db, "gone@example.test", "admin");
      changePerson(db, owner, person.id, { state: "disabled" });
    });
    for (const [email, said] of [["nobody@example.test", "nobody@example.test is not an active person of this server"],
      ["gone@example.test", "gone@example.test is not an active person of this server"],
      ["member@example.test", "member@example.test does not hold bots.manage"]] as const) {
      const server = fakeServer();
      const { io, err } = capture();
      expect(await runHeadless(["team", "apply", writeFile("t.yaml", TEAM), "--as", email], { io, env: env(), request: server.request, operator: { dataDir } })).toBe(5);
      expect(err.join("\n")).toContain(said);
      expect(server.calls).toEqual([]);
    }
    expect(rows().credentials).toEqual([]);
  });

  it("asks for providers.manage when the file has engines, before writing anything, --check included", async () => {
    const file = writeFile("e.yaml", "version: 1\nengines:\n  openai:\n    key: { env: SOME_KEY }\nbots:\n  - name: Helper\n");
    for (const extra of [[], ["--check"]]) {
      const server = fakeServer();
      const { io, err } = capture();
      expect(await runHeadless(["team", "apply", file, "--as", "lean@example.test", ...extra], { io, env: env({ SOME_KEY: "sk-x" }), request: server.request, operator: { dataDir } })).toBe(5);
      expect(err.join("\n")).toContain("lean@example.test does not hold providers.manage");
      expect(server.calls).toEqual([]);
    }
  });

  it("works out what a file needs from its blocks", () => {
    const load = (text: string) => loadTeamFile(writeFile("n.yaml", text));
    expect(neededForApply(load("version: 1\nbots:\n  - name: A\n"))).toEqual(["bots.manage", "bots.create"]);
    expect(neededForApply(load("version: 1\nteams:\n  - name: T\n    prune: true\nbots:\n  - name: A\n    team: T\n"), { prune: true })).toContain("server.manage");
    expect(neededForApply(load("version: 1\nbots:\n  - name: A\n    model: claude/claude-sonnet-5\n"))).toContain("providers.manage");
  });

  it("applies with a credential held in memory only, sent to the container port, ended and audited with counts", async () => {
    const server = fakeServer();
    const { io, out } = capture();
    const code = await runHeadless(["team", "apply", writeFile("t.yaml", TEAM), "--as", "Admin@Example.test", "--json"], { io, env: env({ DMZ_PORT: "8123" }), request: server.request, operator: { dataDir } });
    expect(code).toBe(0);
    expect(JSON.parse(out.join("\n"))).toMatchObject({ ok: true, applied: true, created: 1 });
    expect(server.calls.every((call) => call.endsWith("@http://127.0.0.1:8123"))).toBe(true);
    expect(server.calls).toContain("POST /api/bots @http://127.0.0.1:8123");
    const [credential] = [...server.credentials];
    expect(credential).toMatch(/^dmzo_/);
    expect(server.leaked()).toBeUndefined();
    expect(out.join("\n")).not.toContain(credential!);
    const { credentials, audit } = rows();
    expect(credentials).toHaveLength(1);
    expect(credentials[0]!.ended_at).not.toBeNull();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ event: "team.applied" });
    expect(JSON.parse(audit[0]!.details)).toMatchObject({ created: 1, changed: 0, deleted: 0 });
    expect(JSON.stringify(audit)).not.toContain(credential!);
  });

  it("uses the compose port when DMZ_PORT is not set", async () => {
    const server = fakeServer();
    const { DMZ_PORT: _unused, ...withoutPort } = env();
    expect(await runHeadless(["team", "apply", writeFile("t.yaml", TEAM), "--as", "admin@example.test", "--check"], { io: capture().io, env: withoutPort, request: server.request, operator: { dataDir } })).toBe(6);
    expect(server.calls[0]).toMatch(/@http:\/\/127\.0\.0\.1:8799$/);
  });

  it("writes no team.applied for --check or --dry-run, but still ends the credential", async () => {
    for (const flag of ["--check", "--dry-run"]) {
      const server = fakeServer();
      await runHeadless(["team", "apply", writeFile("t.yaml", TEAM), "--as", "admin@example.test", flag], { io: capture().io, env: env(), request: server.request, operator: { dataDir } });
    }
    const { credentials, audit } = rows();
    expect(audit).toEqual([]);
    expect(credentials.every((row) => row.ended_at !== null)).toBe(true);
  });

  it("ends the credential when the run fails, and no error or output repeats it", async () => {
    for (const refuse of [401, 403]) {
      const server = fakeServer({ refuse });
      const { io, out, err } = capture();
      const code = await runHeadless(["team", "apply", writeFile("t.yaml", TEAM), "--as", "admin@example.test"], { io, env: env(), request: server.request, operator: { dataDir } });
      expect(code).not.toBe(0);
      const [credential] = [...server.credentials];
      expect([...out, ...err].join("\n")).not.toContain(credential!);
      expect(err.join("\n")).not.toContain("token create");
      if (refuse === 403) expect(err.join("\n")).toContain("the server refused this person's request: bots.manage");
    }
    const { credentials, audit } = rows();
    expect(credentials.length).toBe(2);
    expect(credentials.every((row) => row.ended_at !== null)).toBe(true);
    expect(audit).toEqual([]);
  });

  it("scrubs the credential from a network error", async () => {
    let seen = "";
    const request = (async (_path: string, init: RequestInit = {}) => {
      seen = new Headers(init.headers).get("authorization")!.replace("Bearer ", "");
      throw new TypeError(`fetch failed for header ${seen}`);
    }) as any;
    const { io, err, out } = capture();
    await runHeadless(["team", "apply", writeFile("t.yaml", TEAM), "--as", "admin@example.test"], { io, env: env(), request, operator: { dataDir } });
    expect(seen).toMatch(/^dmzo_/);
    expect([...out, ...err].join("\n")).not.toContain(seen);
  });

  it("reads the team file from the standard input with -", async () => {
    const server = fakeServer();
    const { io, out } = capture(TEAM);
    const code = await runHeadless(["team", "apply", "-", "--check", "--as", "admin@example.test", "--json"], { io, env: env(), request: server.request, operator: { dataDir } });
    expect(code).toBe(6);
    expect(JSON.parse(out.join("\n"))).toMatchObject({ ok: false, created: 1, applied: false });
  });

  it("exports to the standard output with --out -, one stderr line for skills, and audits team.exported", async () => {
    const request = (async (path: string) => {
      if (path.startsWith("/api/bots?")) return { bots: [{ id: "b1", name: "Helper", section: "", modelSelection: { instanceId: "claude", model: "m" } }], groups: [] };
      if (path.startsWith("/api/sidebar-sections")) return { sections: [] };
      if (path === "/api/bots/b1/skills") return { skills: [{ name: "one", enabled: true }, { name: "two", enabled: true }] };
      if (path === "/api/config") return {};
      return {};
    }) as any;
    const { io, out, err } = capture();
    const cwd = process.cwd();
    expect(await runHeadless(["team", "export", "--out", "-", "--as", "admin@example.test"], { io, env: env(), request, operator: { dataDir } })).toBe(0);
    expect(process.cwd()).toBe(cwd);
    expect(out.join("\n")).toContain("name: Helper");
    expect(out.join("\n")).not.toContain("skills:");
    expect(err.filter((line) => line.includes("not written"))).toEqual(["2 skills were not written to the standard output: --out FILE writes them beside the file"]);
    const { audit } = rows();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ event: "team.exported" });
    expect(JSON.parse(audit[0]!.details)).toMatchObject({ bots: 1 });
  });
});
