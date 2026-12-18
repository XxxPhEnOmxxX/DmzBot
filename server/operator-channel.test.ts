// The operator credential (2026-12-17-42) opens a request only on the channel the CLI uses inside the container.
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../shared/identity/permissions.ts";
import { resolveRequestAuth, type IdentityGate, type ResolveOptions } from "./request-auth.ts";
import { SessionRegistry } from "./sessions.ts";

const CREDENTIAL = "dmzo_synthetic-credential";
let dir: string;
let sessions: SessionRegistry;
beforeEach(() => {
  vi.stubEnv("DMZ_MODE", "server");
  dir = mkdtempSync(join(tmpdir(), "dmz-operator-channel-"));
  sessions = new SessionRegistry({ file: join(dir, "sessions.json") });
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const record = { id: "op-1", scopes: ["client"], email: "boss@example.test" };
const principal = { personId: "p1", profile: { id: "pr", kind: "member" }, permissions: new Set<Permission>(["bots.manage"]), credential: "operator" };
const gate = (): IdentityGate => ({
  session: () => null,
  scriptToken: () => null,
  operatorCredential: (token) => (token === CREDENTIAL ? ({ ...record, principal } as never) : null),
  sessionEnd: () => "session_unknown",
  renew: () => undefined,
});

/** `socket` is what the connection really is; the headers are what the client wrote. */
function ask(socket: Record<string, unknown>, headers: Record<string, string> = {}, path = "/api/sidebar-sections") {
  const req = { method: "GET", url: path, headers: { host: "127.0.0.1:8799", authorization: `Bearer ${CREDENTIAL}`, ...headers }, socket } as unknown as IncomingMessage;
  const options: ResolveOptions = {
    sessions, cookieName: "dmz_session_test", streamPath: "/api/events", url: new URL(path, "http://127.0.0.1:8799"), loopbackTrust: "none", identity: gate(),
  };
  return resolveRequestAuth(req, options);
}

describe("the channel of the operator credential", () => {
  it("opens on the server's own TCP listener, from a loopback peer", () => {
    expect(ask({ remoteAddress: "127.0.0.1", remoteFamily: "IPv4" }).auth).toMatchObject({ kind: "session", principal: { credential: "operator" } });
    expect(ask({ remoteAddress: "::ffff:127.0.0.1", remoteFamily: "IPv6" }).auth).not.toBeNull();
  });

  it("is refused on the Unix socket Caddy uses (the edge volume), whatever the headers say", () => {
    const result = ask({ remoteAddress: undefined, remoteFamily: undefined });
    expect(result.auth).toBeNull();
    expect(result.status).toBe(401);
  });

  it("is refused from a published port: the docker-proxy peer is the bridge address, not loopback", () => {
    for (const peer of ["172.17.0.1", "172.18.0.1", "192.168.1.20", "203.0.113.9"]) {
      const result = ask({ remoteAddress: peer, remoteFamily: "IPv4" }, { host: "127.0.0.1:8799" });
      expect(result.auth, peer).toBeNull();
      expect(result.status, peer).toBe(401);
    }
  });

  it("is refused when the request carries any proxy header, even from a loopback peer", () => {
    for (const name of ["x-forwarded-for", "x-forwarded-proto", "x-real-ip", "forwarded"]) {
      expect(ask({ remoteAddress: "127.0.0.1", remoteFamily: "IPv4" }, { [name]: "203.0.113.9" }).auth, name).toBeNull();
    }
  });

  it("is refused when the gate does not know the credential", () => {
    expect(ask({ remoteAddress: "127.0.0.1", remoteFamily: "IPv4" }, { authorization: "Bearer dmzo_other" }).auth).toBeNull();
  });
});
