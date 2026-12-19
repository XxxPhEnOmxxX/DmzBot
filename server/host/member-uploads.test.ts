import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../identity/session-record.ts";
import { createUploadOwners, uploadsFor } from "./member-uploads.ts";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function uploads() {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-member-uploads-"));
  made.push(dataDir);
  return uploadsFor(createUploadOwners(dataDir), { perPerson: false });
}

const local: RequestAuth = { kind: "turn" };
const session = (id: string): RequestAuth => ({
  kind: "session", via: "bearer", scopes: ["admin", "client"],
  session: { id, label: id, scopes: ["admin", "client"], createdAt: 0, lastSeenAt: 0, expiresAt: Number.MAX_SAFE_INTEGER } as unknown as SessionRecord,
});

describe("who may discard an uploaded file", () => {
  it("keeps a request that is no session's files together as \"local\", out of every session's reach", () => {
    const owners = uploads();
    owners.note(local, "d.png");
    expect(owners.owns(local, "d.png")).toBe(true);
    expect(owners.owns(session("phone-a"), "d.png")).toBe(false);
  });

  it("keeps a signed-in session's files its own", () => {
    const owners = uploads();
    owners.note(session("s1"), "s.png");
    expect(owners.owns(session("s1"), "s.png")).toBe(true);
    expect(owners.owns(session("s2"), "s.png")).toBe(false);
    expect(owners.owns(local, "s.png")).toBe(false);
  });
});

describe("uploads remembered by person in server mode", () => {
  const person = (userId: string, identityPerson = true): RequestAuth => ({
    kind: "session", via: "bearer", scopes: ["client"],
    session: { id: `sess-${userId}`, label: userId, scopes: ["client"], userId, ...(identityPerson ? { identityPerson: true } : {}), createdAt: 0, lastSeenAt: 0, expiresAt: Number.MAX_SAFE_INTEGER } as unknown as SessionRecord,
  });
  const dir = () => { const dataDir = mkdtempSync(join(tmpdir(), "dmz-member-uploads-")); made.push(dataDir); return dataDir; };
  const serverMode = { perPerson: true };

  it("keeps Ana's upload in her people folder, hers after a restart and not Diego's", () => {
    const dataDir = dir(), ANA = personKeyOf("user-ana");
    uploadsFor(createUploadOwners(dataDir), serverMode).note(person("user-ana"), "a.png");
    expect(existsSync(join(dataDir, "people", ANA, "uploads.json"))).toBe(true);
    const restarted = uploadsFor(createUploadOwners(dataDir), serverMode);
    expect(restarted.owns(person("user-ana"), "a.png")).toBe(true);
    expect(restarted.owns(person("user-diego"), "a.png")).toBe(false);
  });

  it("writes nothing for a session that is not a person of the identity database", () => {
    const dataDir = dir();
    uploadsFor(createUploadOwners(dataDir), serverMode).note(person("user-ana", false), "a.png");
    expect(existsSync(join(dataDir, "people"))).toBe(false);
  });

  it("writes nothing in local mode", () => {
    const dataDir = dir();
    uploadsFor(createUploadOwners(dataDir), { perPerson: false }).note(person("user-ana"), "a.png");
    expect(existsSync(join(dataDir, "people"))).toBe(false);
  });
});
