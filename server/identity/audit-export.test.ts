// Every name and address here is made up for the test.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AUDIT_EVENTS, AUDIT_GROUPS } from "../../shared/identity/audit-events.ts";
import { appendAudit, readAudit, verifyAudit } from "./audit.ts";
import { exportAudit, AUDIT_EXPORT_MAX } from "./audit-export.ts";
import { withTransaction } from "./db.ts";
import { createProfile } from "./profiles.ts";
import { activePerson, temporaryIdentity } from "./test-fixtures.ts";

let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
beforeEach(() => { ({ db, close } = temporaryIdentity()); });
afterEach(() => close());

const write = (event: Parameters<typeof appendAudit>[1]["event"], at: number, actor = "system", target?: string) =>
  withTransaction(db, () => appendAudit(db, { actor, event, target, details: { why: "test" } }, at));

describe("the audit's filters", () => {
  it("lists every event once, in one group", () => {
    const all = AUDIT_GROUPS.flatMap((group) => AUDIT_EVENTS[group]);
    expect(new Set(all).size).toBe(all.length);
  });

  it("combine, and the pages stay right with a filter on", () => {
    for (let i = 1; i <= 7; i += 1) write(i % 2 ? "person.changed" : "token.created", i * 1_000, i < 4 ? "ana" : "bo", i < 6 ? "cy" : undefined);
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

describe("the audit as CSV", () => {
  it("follows the filters, carries no hash and makes a formula-like name safe", () => {
    const person = activePerson(db, "eve@example.test", "member");
    db.prepare("UPDATE people SET name = '=HYPERLINK(1)' WHERE id = ?").run(person.id);
    write("person.changed", 1_000, "system", person.id);
    write("token.created", 2_000, person.id);
    const people = exportAudit(db, { type: "people" });
    const rows = people.split("\n");
    expect(rows[0]).toBe("time,actor,actor_name,event,target,target_name,network,details");
    expect(rows.at(-1)).toBe("");
    const line = rows.find((row) => row.includes("person.changed"))!;
    expect(line).toContain("'=HYPERLINK(1)");
    expect(people).not.toContain("token.created");
    expect(people.toLowerCase()).not.toContain("hash");
    expect(exportAudit(db, { person: person.id, type: "tokens" }).split("\n").filter(Boolean)).toHaveLength(2);
  });

  it("shows a profile's name in the details, which no formula can start", () => {
    createProfile(db, "cli", { name: "=HYPERLINK(1)", requiresCode: false, permissions: [] }, 1_000);
    const line = exportAudit(db, {}).split("\n").find((row) => row.includes("profile.created"))!;
    expect(line).toContain('"{""name"":""=HYPERLINK(1)""');
    expect(line).not.toMatch(/(^|,)"?[=+@-]/);
    expect(verifyAudit(db)).toMatchObject({ ok: true });
  });

  it("stops at 10,000 lines", () => {
    expect(AUDIT_EXPORT_MAX).toBe(10_000);
    const insert = db.prepare("INSERT INTO audit (seq, at, actor, event, target, ip_prefix, details, previous_hash, hash) VALUES (?, ?, 'system', 'session.created', NULL, NULL, '{}', '', '')");
    withTransaction(db, () => { for (let seq = 1; seq <= AUDIT_EXPORT_MAX + 5; seq += 1) insert.run(seq, seq); });
    const rows = exportAudit(db, {}).split("\n").filter(Boolean);
    expect(rows).toHaveLength(AUDIT_EXPORT_MAX + 1);
    expect(rows[1]).toContain(new Date(AUDIT_EXPORT_MAX + 5).toISOString());
  });
});
