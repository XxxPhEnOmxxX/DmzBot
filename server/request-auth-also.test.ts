// A route with `also` (server/identity/route-permissions.ts) asks both permissions again once a slow body is in: one
// taken meanwhile writes nothing (2026-12-17-21, late-body re-check of 2026-12-17-26).
import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

import { createProfile } from "./identity/profiles.ts";
import { createIdentityGate, createSession } from "./identity/sessions.ts";
import { activePerson, temporaryIdentity } from "./identity/test-fixtures.ts";
import { requireSender, resolveRequestAuth } from "./request-auth.ts";
import { SessionRegistry } from "./sessions.ts";

const { db, close } = temporaryIdentity();
const dir = mkdtempSync(join(tmpdir(), "dmz-also-"));
afterAll(() => { vi.unstubAllEnvs(); close(); rmSync(dir, { recursive: true, force: true }); });

describe("a permission a route asks for besides its own", () => {
  it.each(["bots.manage", "connections.own"] as const)("is refused when %s is taken while the body arrives", (taken) => {
    vi.stubEnv("DMZ_MODE", "server");
    const profile = createProfile(db, "cli", { name: `Without ${taken}`, requiresCode: false, permissions: ["connections.own", "bots.manage"] });
    const person = activePerson(db, `${taken}@example.test`, profile.id);
    const token = createSession(db, { person, deviceId: null, verified: true }, Date.now()).token;
    const path = "/api/instances/claude/own-auth/start";
    const req = { method: "POST", url: path, socket: { remoteAddress: "127.0.0.1" }, headers: { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7",
      "x-forwarded-proto": "https", origin: "https://dmz.example.test", "sec-fetch-site": "same-origin", cookie: `__Host-dmz_session=${token}` } } as unknown as IncomingMessage;
    const found = resolveRequestAuth(req, { sessions: new SessionRegistry({ file: join(dir, "sessions.json") }), cookieName: "dmz_session_test", streamPath: "/api/events",
      url: new URL(path, "https://dmz.example.test"), loopbackTrust: "service", identity: createIdentityGate(db), turnBearer: () => false });
    const auth = found.auth!;
    expect(requireSender(req, auth)).toBe(auth);
    db.prepare("DELETE FROM profile_permissions WHERE profile_id = ? AND permission = ?").run(profile.id, taken);
    expect(() => requireSender(req, auth)).toThrowError(expect.objectContaining({ status: 403 }));
  });
});
