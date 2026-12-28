import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

import { AUDIT_EVENTS, AUDIT_GROUPS, type AuditEventName } from "../../shared/identity/audit-events.ts";
import { appendAudit, pruneAudit, readAudit, verifyAudit } from "./audit.ts";
import { openIdentityDb, withTransaction } from "./db.ts";

const dirs: string[] = [];
const open: DatabaseSync[] = [];

function fresh(): DatabaseSync {
  const dir = mkdtempSync(join(tmpdir(), "dmz-identity-audit-"));
  dirs.push(dir);
  const db = openIdentityDb(dir);
  open.push(db);
  return db;
}

afterEach(() => {
  for (const db of open.splice(0)) db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const at = (iso: string) => Date.parse(iso);
const add = (db: DatabaseSync, event: string, when: string, details?: Record<string, string>) =>
  withTransaction(db, () => appendAudit(db, { actor: "system", event: event as AuditEventName, target: "person-1", details }, at(when)));
const hashes = (db: DatabaseSync) => db.prepare("SELECT hash FROM audit ORDER BY seq").all().map((row) => row.hash);

const write = (db: DatabaseSync, event: AuditEventName, at: number, actor = "system", target?: string) =>
  withTransaction(db, () => appendAudit(db, { actor, event, target, details: { why: "test" } }, at));

describe("the audit's filters", () => {
  it("lists every event once, in one group", () => {
    const all = AUDIT_GROUPS.flatMap((group) => AUDIT_EVENTS[group]);
    expect(new Set(all).size).toBe(all.length);
  });

  it("combine, and the pages stay right with a filter on", () => {
    const db = fresh();
    for (let i = 1; i <= 7; i += 1) write(db, i % 2 ? "person.changed" : "token.created", i * 1_000, i < 4 ? "ana" : "bo", i < 6 ? "cy" : undefined);
    expect(readAudit(db, { type: "people" }).events.map((line) => line.seq)).toEqual([7, 5, 3, 1]);
    expect(readAudit(db, { type: "people", person: "ana" }).events.map((line) => line.seq)).toEqual([3, 1]);
    expect(readAudit(db, { person: "cy", from: 2_000, to: 4_000 }).events.map((line) => line.seq)).toEqual([4, 3, 2]);
    const first = readAudit(db, { type: "people", limit: 2 });
    expect(first.events.map((line) => line.seq)).toEqual([7, 5]);
    const second = readAudit(db, { type: "people", limit: 2, before: first.nextBefore! });
    expect(second.events.map((line) => line.seq)).toEqual([3, 1]);
    expect(second.nextBefore).toBeNull();
  });
});

describe("identity audit chain", () => {
  it("chains each line to the one before and verifies", () => {
    const db = fresh();
    add(db, "sign-in.ok", "2026-01-01T00:00:00Z");
    add(db, "sign-in.failed", "2026-01-02T00:00:00Z");
    const rows = db.prepare("SELECT previous_hash, hash FROM audit ORDER BY seq").all();
    expect(rows[0]!.previous_hash).toBe("");
    expect(rows[1]!.previous_hash).toBe(rows[0]!.hash);
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 2 });
  });

  it("belongs to the caller's transaction", () => {
    const db = fresh();
    expect(() => appendAudit(db, { actor: "system", event: "x" as AuditEventName }, 0)).toThrow(/transaction/);
    expect(() =>
      withTransaction(db, () => {
        appendAudit(db, { actor: "system", event: "x" as AuditEventName }, 0);
        throw new Error("cause failed");
      }),
    ).toThrow("cause failed");
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 0 });
  });

  it.each([
    ["an edited line", "UPDATE audit SET event = 'sign-in.ok' WHERE seq = 2", 2],
    ["edited details", "UPDATE audit SET details = '{\"reason\":\"other\"}' WHERE seq = 2", 2],
    ["a removed line", "DELETE FROM audit WHERE seq = 2", 3],
  ])("notices %s", (_label, tamper, seq) => {
    const db = fresh();
    add(db, "a", "2026-01-01T00:00:00Z");
    add(db, "sign-in.failed", "2026-01-02T00:00:00Z", { reason: "password" });
    add(db, "c", "2026-01-03T00:00:00Z");
    db.exec(tamper as string);
    expect(verifyAudit(db)).toMatchObject({ ok: false, seq });
  });

  it("prunes what is older than 12 months and still verifies from the anchor", () => {
    const db = fresh();
    add(db, "old", "2025-01-01T00:00:00Z");
    add(db, "old-too", "2025-02-01T00:00:00Z");
    add(db, "kept", "2025-12-01T00:00:00Z");
    const [, lastRemoved, kept] = hashes(db);
    expect(pruneAudit(db, at("2026-03-01T00:00:00Z"))).toBe(2);
    expect(hashes(db)).toEqual([kept]);
    expect(db.prepare("SELECT value FROM settings WHERE key = 'audit_anchor'").get()).toEqual({ value: lastRemoved });
    add(db, "after", "2026-03-02T00:00:00Z");
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 2 });
    // Pruning again with nothing old changes nothing.
    expect(pruneAudit(db, at("2026-03-03T00:00:00Z"))).toBe(0);
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 2 });
  });

  it.each([
    ["the last line", "DELETE FROM audit WHERE seq = 3", 3],
    ["the last two lines", "DELETE FROM audit WHERE seq > 1", 2],
    ["every line", "DELETE FROM audit", 1],
  ])("notices that %s was cut from the end of the chain", (_label, tamper, seq) => {
    const db = fresh();
    for (const name of ["a", "b", "c"]) add(db, name, "2026-01-01T00:00:00Z");
    db.exec(tamper as string);
    expect(verifyAudit(db)).toMatchObject({ ok: false, seq });
  });

  it("notices that the lines left after a prune were all removed", () => {
    const db = fresh();
    add(db, "old", "2024-01-01T00:00:00Z");
    add(db, "kept", "2025-12-01T00:00:00Z");
    expect(pruneAudit(db, at("2026-03-01T00:00:00Z"))).toBe(1);
    db.exec("DELETE FROM audit");
    expect(verifyAudit(db)).toMatchObject({ ok: false, seq: 2 });
  });

  it("keeps verifying when every line has aged out", () => {
    const db = fresh();
    add(db, "old", "2024-01-01T00:00:00Z");
    expect(pruneAudit(db, at("2026-01-01T00:00:00Z"))).toBe(1);
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 0 });
    add(db, "new", "2026-01-02T00:00:00Z");
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 1 });
  });

  it("hashes canonical JSON, whatever order the keys came in", () => {
    const one = fresh();
    const two = fresh();
    add(one, "e", "2026-01-01T00:00:00Z", { b: "2", a: "1" });
    add(two, "e", "2026-01-01T00:00:00Z", { a: "1", b: "2" });
    expect(hashes(one)).toEqual(hashes(two));
  });
});

describe("reading the identity audit", () => {
  it("pages from the newest line back by cursor, at most 100 a page", () => {
    const db = fresh();
    for (let line = 1; line <= 7; line += 1) add(db, `event.${line}`, "2026-01-01T00:00:00Z");
    const first = readAudit(db, { limit: 3 });
    expect(first.events.map((line) => line.event)).toEqual(["event.7", "event.6", "event.5"]);
    expect(first.nextBefore).toBe(5);
    const second = readAudit(db, { before: first.nextBefore!, limit: 3 });
    expect(second.events.map((line) => line.event)).toEqual(["event.4", "event.3", "event.2"]);
    const last = readAudit(db, { before: second.nextBefore!, limit: 3 });
    expect(last.events.map((line) => line.event)).toEqual(["event.1"]);
    expect(last.nextBefore).toBeNull();
    expect(readAudit(db, { limit: 5000 }).events).toHaveLength(7);
    for (let line = 8; line <= 130; line += 1) add(db, `event.${line}`, "2026-01-01T00:00:00Z");
    expect(readAudit(db, { limit: 5000 }).events).toHaveLength(100);
    expect(readAudit(db, {}).events).toHaveLength(50);
  });

  it("returns what was written and never the chain's hashes", () => {
    const db = fresh();
    withTransaction(db, () => appendAudit(db, { actor: "person-9", event: "sign-in.failed" as AuditEventName, target: "person-1", ipPrefix: "203.0.113", details: { why: "password" } }, at("2026-02-03T04:05:06Z")));
    const [line] = readAudit(db, {}).events;
    expect(line).toEqual({ seq: 1, at: at("2026-02-03T04:05:06Z"), actor: "person-9", event: "sign-in.failed", target: "person-1", ipPrefix: "203.0.113", details: { why: "password" } });
    expect(JSON.stringify(line)).not.toMatch(/hash/i);
  });

  it("writes nothing", () => {
    const db = fresh();
    add(db, "a", "2026-01-01T00:00:00Z");
    const before = hashes(db);
    readAudit(db, { limit: 10 });
    expect(hashes(db)).toEqual(before);
    expect(db.isTransaction).toBe(false);
  });
});


describe("a refused action on the Audit page", () => {
  it("is a line of the agents group, in the hash chain", () => {
    const db = fresh();
    write(db, "agents.denied", at("2026-12-24T00:00:00Z"));
    expect(readAudit(db, { type: "agents" }).events.map((line) => line.event)).toEqual(["agents.denied"]);
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 1 });
  });
});

describe("a secret that reaches a line's details", () => {
  it("is not kept, and the chain still holds", () => {
    const db = fresh(), token = [String(123456789), "Ab_9-".repeat(7)].join(":");
    withTransaction(db, () => {
      appendAudit(db, { actor: "system", event: "agents.messenger-changed", details: { name: "Caixa", reason: `https://api.telegram.org/bot${token}/getMe`, key: "k_12", on: true, count: 2, gone: null } });
      appendAudit(db, { actor: "system", event: "agents.messenger-removed" });
    });
    expect(JSON.stringify(db.prepare("SELECT details FROM audit").all())).not.toContain(token);
    expect(readAudit(db, {}).events[1]!.details).toEqual({ name: "Caixa", reason: `https://api.telegram.org/bot«redacted ${token.length} chars»/getMe`, key: "k_12", on: true, count: 2, gone: null });
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 2 });
  });
});
