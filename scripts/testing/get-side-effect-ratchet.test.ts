// In server mode a GET changes nothing (spec 2026-12-12, M4): a write to identity.db or through `server/atomic.ts`
// while one is being answered is a violation, but for the exceptions `server/request-context.ts` names and explains.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { writeFileAtomic } from "../../server/atomic.ts";
import { openIdentityDb } from "../../server/identity/db.ts";
import { createPerson } from "../../server/identity/people.ts";
import { createIdentityGate, createSession } from "../../server/identity/sessions.ts";
import { asUpkeep, enterRequest, withWritePurpose } from "../../server/request-context.ts";
import { clientApiPaths, startIdentityServer, type IdentityServer } from "../../server/testing/identity-server.ts";

/** Runs `work` as the handling of one request, leaving nothing behind for the next test. */
const during = async (method: string, work: () => void) => {
  await new Promise<void>((resolve, reject) => setImmediate(() => {
    try {
      enterRequest(method, "/api/identity/people/0f9c1b7e-synthetic-id");
      work();
      resolve();
    } catch (error) { reject(error); }
  }));
};

describe("the guard", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-get-guard-")); vi.stubEnv("DMZ_GET_WRITES", "throw"); vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });

  it("refuses a write to a file and to identity.db during a GET, and lets them through otherwise", async () => {
    const db = openIdentityDb(dir);
    const save = () => writeFileAtomic(join(dir, "saved.json"), "{}");
    const insert = () => db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(String(Math.random()), "1");
    await expect(during("GET", save)).rejects.toThrow("GET wrote");
    await expect(during("GET", insert)).rejects.toThrow("GET wrote: /api/identity/:id/:id -> identity.db INSERT INTO settings");
    await during("POST", () => { save(); insert(); });
    save();
    db.close();
  });

  it("lets a GET slide the term of the session it came with", async () => {
    const db = openIdentityDb(dir);
    const person = createPerson(db, { email: "owner@example.test", profileId: "owner", state: "active" }, "cli");
    const session = createSession(db, { person, deviceId: null, verified: true }, 1_800_000_000_000);
    const gate = createIdentityGate(db, () => 1_800_000_000_000 + 3_600_000);
    await during("GET", () => gate.renew(session.id));
    expect(db.prepare("SELECT last_used_at AS at FROM sessions").get()!.at).toBe(1_800_003_600_000);
    db.close();
  });

  it("lets the server's own upkeep write when a GET sets it off, and refuses that GET's own writes before and after it", async () => {
    const db = openIdentityDb(dir);
    const save = () => writeFileAtomic(join(dir, "saved.json"), "{}");
    const insert = () => db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(String(Math.random()), "1");
    await during("GET", () => asUpkeep("automation-check", () => { save(); insert(); }));
    await expect(during("GET", () => { asUpkeep("automation-check", () => {}); save(); })).rejects.toThrow("GET wrote");
    await expect(during("GET", () => { asUpkeep("automation-check", () => {}); insert(); })).rejects.toThrow("GET wrote");
    db.close();
  });

  it("knows every place that runs as upkeep", () => {
    const users = execFileSync("git", ["grep", "-lE", "asUpkeep[<(]", "--", "server/*.ts", ":!*.test.ts"], { encoding: "utf8" }).trim().split("\n");
    expect(users.sort(), "upkeep is never what a request asks for: say why in server/request-context.ts").toEqual(["server/host/automation-authority.ts", "server/request-context.ts"]);
  });

  it.each(["own-dmzbot", "engine-status"] as const)("lets the %s purpose write a file, and nothing else: identity.db stays refused, and outside it all is as before", async (purpose) => {
    const db = openIdentityDb(dir);
    const save = () => writeFileAtomic(join(dir, "saved.json"), "{}");
    const insert = () => db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(String(Math.random()), "1");
    await during("GET", () => withWritePurpose(purpose, save));
    await expect(during("GET", () => withWritePurpose(purpose, insert))).rejects.toThrow("GET wrote: /api/identity/:id/:id -> identity.db INSERT INTO settings");
    await expect(during("GET", save), "outside the purpose").rejects.toThrow("GET wrote");
    await expect(during("GET", () => { withWritePurpose(purpose, () => {}); save(); }), "the purpose ends with the call").rejects.toThrow("GET wrote");
    db.close();
  });

  it("only logs in production, once, without what was written", async () => {
    vi.stubEnv("DMZ_GET_WRITES", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const save = () => writeFileAtomic(join(dir, "synthetic-name.json"), "{}");
    await during("GET", save);
    await during("GET", save);
    expect(warn.mock.calls).toEqual([["GET wrote: /api/identity/:id/:id -> a file"]]);
  });
});

describe("the GETs of the client in server mode", () => {
  let server: IdentityServer;
  beforeAll(async () => { server = await startIdentityServer({ DMZ_GET_WRITES: "throw" }); }, 60_000);
  afterAll(async () => { await server?.stop(); });

  it("change nothing", async () => {
    const cookie = server.ownerCookie();
    expect(await server.call("GET", "/api/identity/me", cookie)).toBe(200);
    for (const path of clientApiPaths()) await server.call("GET", path, cookie);
    expect(server.output().split("\n").filter((line) => line.includes("GET wrote"))).toEqual([]);
    // Still up: a write a GET left for later would have thrown outside any request.
    expect(await server.call("GET", "/api/health", cookie)).toBe(200);
  }, 240_000);
});
