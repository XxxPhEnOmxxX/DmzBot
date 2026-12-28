import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { linkRecord } from "../agent-links/fixtures.ts";
import { agentLinkStore } from "./agent-links.ts";
import { readAudit } from "./audit.ts";
import { openIdentityDb } from "./db.ts";

let dir: string;
let db: DatabaseSync;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-agent-links-"));
  db = openIdentityDb(dir);
  for (const id of ["ana", "bruno", "adm"]) {
    db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', 'member', 'active', 0, 0)").run(id, `${id}@example.test`);
  }
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("agent link store", () => {
  const full = linkRecord({
    pairId: "pair", from: { kind: "group", id: "sales", scope: "bots-all" }, to: { kind: "bot", id: "billing" },
    can: ["ask", "work"], mode: "granted", released: { sources: ["calendar"], classes: ["write"], files: [{ name: "prices.txt", path: "/own/prices.txt" }] },
    maxRounds: 3, expiresAt: 99, adminBy: "adm", adminAt: 2, fromPausedBy: "ana", toPausedBy: "bruno",
  });

  it("gives back what was written, both ends and terms", () => {
    const store = agentLinkStore(db);
    store.insert(full);
    store.insert(linkRecord({ id: "l2" }));
    expect(store.get("l1")).toEqual(full);
    expect(store.get("l2")).toEqual(linkRecord({ id: "l2" }));
    expect(store.get("nope")).toBeNull();
  });

  it("keeps who made a link of the administration apart from who reads it", () => {
    const store = agentLinkStore(db), made = linkRecord({ origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm" });
    store.insert(made);
    expect(store.get("l1")).toEqual(made);
  });

  it("lists all, or those touching an end", () => {
    const store = agentLinkStore(db);
    store.insert(full);
    store.insert(linkRecord({ id: "l2" }));
    expect(store.list().map((link) => link.id).sort()).toEqual(["l1", "l2"]);
    expect(store.list({ kind: "person", id: "bruno" }).map((link) => link.id)).toEqual(["l2"]);
    expect(store.list({ kind: "group", id: "sales", scope: "people" })).toEqual([]);
    expect(store.list({ kind: "group", id: "sales", scope: "bots-all" }).map((link) => link.id)).toEqual(["l1"]);
  });

  it("saves a change over the same row", () => {
    const store = agentLinkStore(db);
    store.insert(linkRecord());
    store.save(linkRecord({ state: "ended", endedBy: "ana", endedAt: 7, updatedAt: 7 }));
    expect(store.get("l1")).toMatchObject({ state: "ended", endedBy: "ana", endedAt: 7 });
  });

  it("starts with only the owners combining, and keeps the chosen setting", () => {
    const store = agentLinkStore(db);
    expect(store.policy()).toBe("owners");
    store.setPolicy("admin");
    expect(agentLinkStore(db).policy()).toBe("admin");
  });

  it("writes the audit line with the change or not at all", () => {
    const store = agentLinkStore(db);
    expect(() => store.transaction(() => {
      store.insert(linkRecord());
      store.audit({ actor: "ana", event: "agents.link-created", target: "l1" }, 5);
      throw new Error("no");
    })).toThrow("no");
    expect(store.get("l1")).toBeNull();
    expect(readAudit(db, {}).events).toEqual([]);
  });
});
