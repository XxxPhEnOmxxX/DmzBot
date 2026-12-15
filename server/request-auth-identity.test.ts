// The request gate in server mode: only identity.db opens a session.
import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createIdentityGate, createSession } from "./identity/sessions.ts";
import { findRoute } from "./identity/route-gate.ts";
import { internalRuleOf } from "./identity/internal-route-permissions.ts";
import { ROUTE_PERMISSIONS } from "./identity/route-permissions.ts";
import { activePerson, temporaryIdentity } from "./identity/test-fixtures.ts";
import { resolveRequestAuth, type ResolveOptions } from "./request-auth.ts";
import { SessionRegistry } from "./sessions.ts";

let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
let dir: string;
let sessions: SessionRegistry;
beforeEach(() => {
  ({ db, close } = temporaryIdentity());
  dir = mkdtempSync(join(tmpdir(), "dmz-old-sessions-"));
  sessions = new SessionRegistry({ file: join(dir, "sessions.json") });
});
afterEach(() => {
  vi.unstubAllEnvs();
  close();
  rmSync(dir, { recursive: true, force: true });
});

const OLD_COOKIE = "dmz_session_test";
const HOST = "dmz.example.test";
const person = (role: "admin" | "member" = "admin") => activePerson(db, `${role}@example.test`, role);
const signedIn = (role: "admin" | "member" = "admin") => createSession(db, { person: person(role), deviceId: null, verified: true }, Date.now()).token;

const TURN_BEARER = "Bearer synthetic-turn-bearer";
const PROXIED = { host: HOST, "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https" };
const HERE = { host: "127.0.0.1:4100" };

function ask(path: string, headers: Record<string, string>, { method = "GET", identity = true, from = PROXIED, ...more }: { method?: string; identity?: boolean; from?: Record<string, string> } & Partial<Omit<ResolveOptions, "identity">> = {}) {
  const req = { method, url: path, headers: { ...from, ...headers }, socket: { remoteAddress: "127.0.0.1" } } as unknown as IncomingMessage;
  const options: ResolveOptions = {
    sessions, cookieName: OLD_COOKIE, streamPath: "/api/events", url: new URL(path, `https://${HOST}`), loopbackTrust: "service",
    ...(identity ? { identity: createIdentityGate(db) } : {}),
    turnBearer: (header) => header === TURN_BEARER,
    ...more,
  };
  return resolveRequestAuth(req, options);
}
const cookie = (token: string) => ({ cookie: `__Host-dmz_session=${token}`, origin: `https://${HOST}`, "sec-fetch-site": "same-origin" });

describe("server mode: who the gate lets in", () => {
  it("opens a session from the __Host-dmz_session cookie, on the server's own pages only", () => {
    vi.stubEnv("DMZ_MODE", "server");
    const token = signedIn();
    expect(ask("/api/bots", cookie(token)).auth).toMatchObject({ kind: "session", via: "cookie", scopes: ["admin", "client"] });
    expect(ask("/api/bots", { ...cookie(token), origin: "https://elsewhere.example.test", "sec-fetch-site": "cross-site" }).auth).toBeNull();
    expect(ask("/api/bots", { authorization: `Bearer ${token}` }).auth).toBeNull();
    expect(ask(`/api/bots?session=${token}`, {}).auth).toBeNull();
  });

  it("opens nothing for a credential of local mode's registry, by cookie, bearer or stream ticket", () => {
    const old = sessions.issue({ label: "laptop", scopes: ["admin", "client"] });
    const ticket = sessions.issueStreamTicket(old.session.id).ticket;
    const attempts = [
      ["/api/bots", { cookie: `${OLD_COOKIE}=${old.token}`, origin: `https://${HOST}`, "sec-fetch-site": "same-origin" }],
      ["/api/bots", { authorization: `Bearer ${old.token}` }],
      [`/api/events?ticket=${ticket}`, {}],
      ["/api/bots", cookie(old.token)],
    ] as const;
    // Local mode takes the first three: the fixtures are real credentials.
    expect(ask("/api/bots", attempts[1][1], { identity: false }).auth).toMatchObject({ kind: "session" });
    vi.stubEnv("DMZ_MODE", "server");
    for (const identity of [true, false]) {
      for (const [path, headers] of attempts) {
        expect(ask(path, headers, { identity })).toMatchObject({ auth: null, status: 401 });
      }
    }
  });

  it("says why an ended session stopped working", () => {
    vi.stubEnv("DMZ_MODE", "server");
    const token = signedIn();
    db.prepare("UPDATE sessions SET ended_at = 1, end_reason = 'session_role_changed'").run();
    expect(ask("/api/bots", cookie(token))).toMatchObject({ auth: null, status: 401, code: "session_role_changed" });
  });

  it("holds a session that must change its password to that and to signing out", () => {
    vi.stubEnv("DMZ_MODE", "server");
    const token = signedIn();
    db.prepare("UPDATE people SET must_change_password = 1").run();
    expect(ask("/api/bots", cookie(token))).toMatchObject({ auth: null, status: 403, errorKey: "serverError.identity.passwordChangeRequired" });
    for (const [method, path] of [
      ["POST", "/api/identity/me/password"], ["POST", "/api/auth/logout"], ["POST", "/api/identity/reauth"],
      ["POST", "/api/identity/reauth/code"], ["GET", "/api/identity/me"], ["GET", "/api/auth/session"],
    ] as const) {
      expect(ask(path, cookie(token), { method }).auth, `${method} ${path}`).toMatchObject({ kind: "session" });
    }
  });

  it("takes a script token as a bearer only, never as admin", async () => {
    vi.stubEnv("DMZ_MODE", "server");
    const { createHash } = await import("node:crypto");
    const token = "dmzt_synthetic-token-for-the-test";
    db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, scopes, created_at, expires_at) VALUES ('t1', ?, 'ci', ?, 'dmzt_sy', 'client', 0, ?)")
      .run(person().id, createHash("sha256").update(token).digest("hex"), Date.now() + 60_000);
    expect(ask("/api/bots", { authorization: `Bearer ${token}` }).auth).toMatchObject({ kind: "session", via: "bearer", scopes: ["client"] });
    expect(ask("/api/bots", cookie(token)).auth).toBeNull();
    expect(ask(`/api/events?token=${token}`, {}).auth).toBeNull();
  });

  it("never lets a script token into an account route, and holds it to the permissions it carries", async () => {
    vi.stubEnv("DMZ_MODE", "server");
    const { createHash } = await import("node:crypto");
    const token = "dmzt_synthetic-token-for-the-test";
    db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, scopes, created_at, expires_at, permissions) VALUES ('t2', ?, 'ci', ?, 'dmzt_sy', 'client', 0, ?, 'routines.create')")
      .run(person().id, createHash("sha256").update(token).digest("hex"), Date.now() + 60_000);
    const bearer = { authorization: `Bearer ${token}` };
    expect(ask("/api/identity/me", bearer)).toMatchObject({ auth: null, status: 403, refusal: { code: "permission" } });
    expect(ask("/api/routines", bearer, { method: "POST" }).auth).toMatchObject({ kind: "session", via: "bearer" });
    expect(ask("/api/keys", bearer, { method: "POST" })).toMatchObject({ auth: null, status: 403, refusal: { code: "permission", permission: "providers.manage" } });
  });

  it("answers an undeclared route 403 to a person, even the owner", () => {
    vi.stubEnv("DMZ_MODE", "server");
    const token = createSession(db, { person: activePerson(db, "boss@example.test", "owner"), deviceId: null, verified: true }, Date.now()).token;
    expect(ask("/api/made-up", cookie(token))).toMatchObject({ auth: null, status: 403, refusal: { code: "route_undeclared" } });
  });
});

describe("server mode: this machine is a stranger like any other", () => {
  const CLI_SECRET = "c".repeat(43), DESKTOP_SECRET = "synthetic-desktop-capability";
  const TRUSTS = ["none", "service", "owner"] as const;
  beforeEach(() => vi.stubEnv("DMZ_MODE", "server"));

  it("opens no line of the table without a session, whatever trust the gate is told of", () => {
    let asked = 0;
    for (const entry of ROUTE_PERMISSIONS) {
      const path = entry.path.replace(/:\w+/g, "x").replace(/\/\*$/, "/x");
      for (const method of entry.methods) {
        for (const loopbackTrust of TRUSTS) {
          // A bot's internal route that is off says so to everyone; the server answers every other `off` before the gate.
          const off = findRoute(method, path)?.rule === "turn" && internalRuleOf(method, path)?.turn === "off";
          expect([method, path, loopbackTrust, ask(path, {}, { method, from: HERE, loopbackTrust })]).toMatchObject([method, path, loopbackTrust, { auth: null, status: off ? 404 : 401 }]);
          asked += 1;
        }
      }
    }
    expect(asked).toBeGreaterThan(1_000);
  });

  it.each([
    ["DELETE", "/api/bots/x/queue/y"], ["POST", "/api/bots/x/tasks"], ["POST", "/api/threads/x/respond"], ["GET", "/api/threads/x/messages"],
    ["GET", "/api/attachments/x"], ["GET", "/api/bots"], ["GET", "/api/auth/session"],
  ])("keeps %s %s to signed-in people", (method, path) => {
    expect(ask(path, {}, { method, from: HERE })).toMatchObject({ auth: null, status: 401, errorKey: "serverError.identity.signIn" });
    expect(ask(path, cookie(signedIn("member")), { method }).auth).toMatchObject({ kind: "session" });
  });

  it("gives the CLI's shortcut no scope, with its header or without", () => {
    for (const [method, path] of [["GET", "/api/auth/pairing"], ["POST", "/api/auth/pairing"], ["GET", "/api/auth/sessions"]] as const) {
      for (const headers of [{}, { "x-dmzbot-cli-owner": CLI_SECRET }] as Record<string, string>[]) {
        for (const loopbackTrust of TRUSTS) expect(ask(path, headers, { method, from: HERE, cliOwnerToken: CLI_SECRET, loopbackTrust })).toMatchObject({ auth: null });
      }
    }
  });

  it("gives nothing to the desktop's capability, the companion's or a browser of this machine", () => {
    const local = { loopbackMutationToken: DESKTOP_SECRET, companionMutationToken: DESKTOP_SECRET, trustLocalBrowser: true, loopbackTrust: "owner" as const };
    for (const headers of [
      { "x-dmzbot-desktop-owner": DESKTOP_SECRET },
      { "x-dmzbot-companion-auth": DESKTOP_SECRET, "x-dmzbot-companion": "1", "x-dmzbot-companion-device": "phone" },
      { origin: "http://127.0.0.1:4100", "sec-fetch-site": "same-origin" },
    ] as Record<string, string>[]) {
      expect(ask("/api/bots", headers, { from: HERE, ...local })).toMatchObject({ auth: null, status: 401 });
    }
  });

  it("counts the seats for a session with usage.manage, not for this machine or a script token", async () => {
    expect(ask("/api/seats", {}, { from: HERE })).toMatchObject({ auth: null, status: 401 });
    const owner = createSession(db, { person: activePerson(db, "boss@example.test", "owner"), deviceId: null, verified: true }, Date.now()).token;
    expect(ask("/api/seats", cookie(owner)).auth).toMatchObject({ kind: "session" });
    const { createHash } = await import("node:crypto");
    const token = "dmzt_synthetic-token-for-the-test";
    db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, scopes, created_at, expires_at, permissions) VALUES ('t4', ?, 'ci', ?, 'dmzt_sy', 'client', 0, ?, 'usage.manage')")
      .run(activePerson(db, "other@example.test", "admin").id, createHash("sha256").update(token).digest("hex"), Date.now() + 60_000);
    for (const from of [PROXIED, HERE]) {
      expect(ask("/api/seats", { authorization: `Bearer ${token}` }, { from })).toMatchObject({ auth: null, status: 403, refusal: { code: "permission", permission: "usage.manage" } });
    }
  });
});

describe("a gate told to trust this machine with nothing", () => {
  it("opens nothing to it, in a process that does not say server mode too", () => {
    for (const path of ["/api/bots", "/api/health", "/api/internal/threads"]) {
      expect(ask(path, {}, { identity: false, from: HERE, loopbackTrust: "none" })).toMatchObject({ auth: null, status: 401 });
    }
  });
});

describe("server mode: who reaches a bot's internal routes", () => {
  const path = "/api/internal/threads";
  beforeEach(() => vi.stubEnv("DMZ_MODE", "server"));

  it("takes a live turn's bearer, wherever the connection comes from", () => {
    for (const from of [PROXIED, HERE]) {
      expect(ask(path, { authorization: TURN_BEARER }, { method: "POST", from })).toMatchObject({ auth: { kind: "loopback", trust: "service" } });
    }
  });

  it("answers 401 to this machine without a bearer, and to a bearer that is no live turn's", () => {
    for (const from of [PROXIED, HERE]) {
      for (const headers of [{}, { authorization: "Bearer made-up" }, { authorization: "Basic eDp5" }] as Record<string, string>[]) {
        expect(ask(path, headers, { method: "POST", from })).toMatchObject({ auth: null, status: 401 });
      }
    }
  });

  it("answers 401 to a signed-in person, the owner too, by cookie or script token", async () => {
    const owner = createSession(db, { person: activePerson(db, "boss@example.test", "owner"), deviceId: null, verified: true }, Date.now()).token;
    expect(ask("/api/bots", cookie(owner)).auth).toMatchObject({ kind: "session" });
    expect(ask(path, cookie(owner))).toMatchObject({ auth: null, status: 401 });
    const { createHash } = await import("node:crypto");
    const token = "dmzt_synthetic-token-for-the-test";
    db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, scopes, created_at, expires_at) VALUES ('t3', ?, 'ci', ?, 'dmzt_sy', 'client', 0, ?)")
      .run(person().id, createHash("sha256").update(token).digest("hex"), Date.now() + 60_000);
    expect(ask("/api/bots", { authorization: `Bearer ${token}` }).auth).toMatchObject({ kind: "session" });
    expect(ask(path, { authorization: `Bearer ${token}` })).toMatchObject({ auth: null, status: 401 });
  });

  it("refuses a turn an internal route without a line (403), and one that is off (404)", () => {
    expect(ask("/api/internal/made-up", { authorization: TURN_BEARER }, { method: "POST", from: HERE })).toMatchObject({ auth: null, status: 403, refusal: { code: "route_undeclared" } });
    expect(ask("/api/internal/phone/claim", { authorization: TURN_BEARER }, { method: "POST", from: HERE })).toMatchObject({ auth: null, status: 404, refusal: { code: "server_mode" } });
  });

  it("opens no other route with a turn's bearer from outside this machine", () => {
    expect(ask("/api/bots", { authorization: TURN_BEARER })).toMatchObject({ auth: null, status: 401 });
  });

  it("refuses every bearer when the server gives the gate no way to check one", () => {
    const req = { method: "POST", url: path, headers: { ...HERE, authorization: TURN_BEARER }, socket: { remoteAddress: "127.0.0.1" } } as unknown as IncomingMessage;
    expect(resolveRequestAuth(req, { sessions, cookieName: OLD_COOKIE, streamPath: "/api/events", url: new URL(path, `https://${HOST}`), loopbackTrust: "service", identity: createIdentityGate(db) }))
      .toMatchObject({ auth: null, status: 401 });
  });
});

describe("local mode", () => {
  it("never asks the table of internal routes: the handler checks the bearer, as before", () => {
    for (const path of ["/api/internal/threads", "/api/internal/made-up", "/api/internal/phone/claim"]) {
      expect(ask(path, {}, { method: "POST", identity: false, from: HERE })).toMatchObject({ auth: { kind: "loopback", trust: "service" } });
    }
  });
});
