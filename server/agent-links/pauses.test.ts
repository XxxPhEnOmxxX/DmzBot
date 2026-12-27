import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { agentLinkStore } from "../identity/agent-links.ts";
import { openIdentityDb } from "../identity/db.ts";
import { factsOf, linkRecord, world } from "./fixtures.ts";
import { newlyPaused } from "./pauses.ts";

const cleanups: Array<() => void> = [];
afterEach(() => { for (const close of cleanups.splice(0)) close(); });

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-link-pauses-"));
  const db = openIdentityDb(dir);
  cleanups.push(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  for (const id of ["ana", "bruno", "gina", "adm"]) {
    db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', 'member', 'active', 0, 0)").run(id, `${id}@example.test`);
  }
  const store = agentLinkStore(db), at = world();
  store.insert(linkRecord({ to: { kind: "bot", id: "billing" }, grantedBy: "gina" }));
  const check = () => newlyPaused(store, factsOf(at), 100).map(({ link }) => link.id);
  return { store, at, check };
}

describe("links that just lost their grant", () => {
  it("says each once, and again only after the grant came back or changed hands", () => {
    const { store, at, check } = setup();
    expect(check()).toEqual([]);
    at.inactive.add("gina");
    expect(check()).toEqual(["l1"]);
    expect(check()).toEqual([]);
    at.inactive.clear();
    expect(check()).toEqual([]);
    at.managers.delete("gina");
    expect(check()).toEqual(["l1"]);
    store.save({ ...store.get("l1")!, grantedBy: "adm" });
    at.inactive.add("adm");
    expect(check()).toEqual(["l1"]);
  });

  it("says nothing of who only asked, of a link a side paused or of one undone", () => {
    const { store, at, check } = setup();
    at.inactive.add("ana");
    expect(check()).toEqual([]);
    at.inactive.add("gina");
    store.save({ ...store.get("l1")!, toPausedBy: "adm" });
    expect(check()).toEqual([]);
    store.save({ ...store.get("l1")!, toPausedBy: null, state: "ended", endedAt: 1 });
    expect(check()).toEqual([]);
  });
});
