// `bots pause`, `bots resume` and `stop --all` on a server in server mode (2026-12-14-26, 4b.5; decisions.md#pausar-e-parar-pelo-cli-com-operador):
// only inside the container, with --as EMAIL, on the ten-minute credential `team apply` uses. The shortcut of the owner that
// once let the CLI pause bots is gone, and /api/paused asks for server.manage, which a script token never holds.
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { openIdentityDb } from "../identity/db.ts";
import { createProfile } from "../identity/profiles.ts";
import { activePerson } from "../identity/test-fixtures.ts";
import { runHeadless } from "./main.ts";
import type { HeadlessIo } from "./output.ts";

type Rec = Record<string, any>;
let dir: string, dataDir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-fleet-operator-"));
  dataDir = join(dir, "data");
  mkdirSync(dataDir);
  const db = openIdentityDb(dataDir);
  const owner = activePerson(db, "owner@example.test", "owner").id;
  activePerson(db, "admin@example.test", "admin");
  activePerson(db, "member@example.test", "member");
  const lean = createProfile(db, owner, { name: "Bots only", requiresCode: false, permissions: ["bots.manage"] });
  activePerson(db, "lean@example.test", lean.id);
  db.close();
});
afterEach(async () => { await removeTempDir(dir); });

const env = (extra: Rec = {}) => ({ DMZ_MODE: "server", DMZ_DATA_DIR: dataDir, DMZ_PORT: "8123", DMZ_PUBLIC_URL: "https://dmz.example.test", ...extra });
function capture() {
  const out: string[] = [], err: string[] = [];
  const io: HeadlessIo = { out: (t) => { out.push(t); }, err: (t) => { err.push(t); }, readStdin: async () => "" };
  return { io, out, err };
}

/** A server that records what it was asked, with the bearer each call carried. */
function fakeServer() {
  const calls: string[] = [], bearers = new Set<string>();
  const request = async (path: string, init: RequestInit = {}, baseUrl?: string) => {
    calls.push(`${init.method ?? "GET"} ${path} @${baseUrl}`);
    bearers.add((new Headers(init.headers).get("authorization") ?? "").replace(/^Bearer /, ""));
    if (path.startsWith("/api/bots")) return { bots: [{ id: "b1", name: "Helper" }], groups: [] };
    if (path === "/api/paused" && init.method === "POST") return { stopped: 0 };
    if (path === "/api/turns/stop") return { stopped: 0 };
    return {};
  };
  return { request: request as any, calls, bearers };
}
const credentialRows = () => { const db = openIdentityDb(dataDir); try { return db.prepare("SELECT ended_at FROM operator_credentials").all() as Rec[]; } finally { db.close(); } };

describe.each([
  [["bots", "pause", "--all"], "POST /api/paused"],
  [["bots", "resume", "--all"], "POST /api/paused"],
  [["stop", "--all", "--yes"], "POST /api/turns/stop"],
])("%j in server mode", (argv, call) => {
  it("runs as the person --as names, on the container's port, with a credential it ends", async () => {
    const server = fakeServer();
    const { io } = capture();
    expect(await runHeadless([...argv, "--as", "Admin@Example.test"], { io, env: env(), request: server.request, operator: { dataDir } })).toBe(0);
    expect(server.calls).toContain(`${call} @http://127.0.0.1:8123`);
    expect(server.calls.every((line) => line.endsWith("@http://127.0.0.1:8123"))).toBe(true);
    expect([...server.bearers].every((bearer) => bearer.startsWith("dmzo_"))).toBe(true);
    expect(credentialRows().every((row) => row.ended_at !== null)).toBe(true);
  });

  it("needs --as, and says where it runs", async () => {
    const server = fakeServer();
    const { io, err } = capture();
    expect(await runHeadless([...argv], { io, env: env(), request: server.request, operator: { dataDir } })).toBe(2);
    expect(err.join("\n")).toContain("--as EMAIL");
    expect(server.calls).toEqual([]);
  });

  it("refuses a person without server.manage and changes nothing", async () => {
    for (const email of ["member@example.test", "lean@example.test"]) {
      const server = fakeServer();
      const { io, err } = capture();
      expect(await runHeadless([...argv, "--as", email], { io, env: env(), request: server.request, operator: { dataDir } })).toBe(5);
      expect(err.join("\n")).toContain(`${email} does not hold server.manage`);
      expect(server.calls).toEqual([]);
    }
    expect(credentialRows()).toEqual([]);
  });

  it("runs only inside the container, where the data folder has the identity database", async () => {
    mkdirSync(join(dir, "empty"));
    const server = fakeServer();
    const { io } = capture();
    expect(await runHeadless([...argv, "--as", "admin@example.test"], { io, env: env({ DMZ_DATA_DIR: join(dir, "empty") }), request: server.request, operator: { dataDir: join(dir, "empty") } })).toBe(5);
    expect(server.calls).toEqual([]);
  });
});

describe("what stays as it was", () => {
  it("stops the named bots with the token or the saved sign-in, no --as asked", async () => {
    const server = fakeServer();
    const { io, err } = capture();
    const code = await runHeadless(["stop", "Helper", "--yes"], { io, env: env({ DMZBOT_TOKEN: "dmzt_synthetic" }), request: server.request, operator: { dataDir } });
    expect(err.join("\n")).not.toContain("--as");
    expect(code).toBe(0);
    expect([...server.bearers].every((bearer) => !bearer.startsWith("dmzo_"))).toBe(true);
  });
});
