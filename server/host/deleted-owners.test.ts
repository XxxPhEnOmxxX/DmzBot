import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import type { StoreChange } from "../store.ts";
import { createDeletedOwners, KEPT_CONVERSATIONS } from "./deleted-owners.ts";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-deleted-owners-")); });
afterEach(async () => { await removeTempDir(dir); });

function open(kept?: number) {
  const listeners: ((change: StoreChange) => void)[] = [];
  const store = { threadsGoing: (_ids: readonly string[]) => {}, onChange: (listener: (change: StoreChange) => void) => { listeners.push(listener); return () => {}; } };
  const owners = createDeletedOwners({ dataDir: dir, nobody: "p_nobody", privateTo: (id) => (id.startsWith("ana") ? "p_ana" : id.startsWith("lost") ? "p_nobody" : null),
    roomOf: () => undefined, roomExists: () => false, hasRoutine: () => false, roomViewers: () => [], isActive: () => true, kept });
  owners.install(store);
  const remove = (threadId: string, botId: string | undefined = "bot") => {
    store.threadsGoing([threadId]);
    for (const listener of listeners) listener({ type: "thread.deleted", threadId, ...(botId ? { botId } : {}) });
  };
  return { owners, store, remove };
}

describe("whose a deleted conversation was", () => {
  it("is kept for a person's own alone, and only once it is really gone", () => {
    const { owners, store, remove } = open();
    remove("ana-1");
    remove("lost-1");
    remove("shared-1");
    remove("ana-of-a-deleted-bot", "");
    store.threadsGoing(["ana-that-stayed"]);
    expect(owners.personOf("ana-1")).toBe("p_ana");
    for (const id of ["lost-1", "shared-1", "ana-of-a-deleted-bot", "ana-that-stayed"]) expect(owners.personOf(id)).toBeNull();
  });

  it("keeps the newest alone, up to its limit, across a restart", async () => {
    expect(KEPT_CONVERSATIONS).toBe(10_000);
    const first = open(2);
    for (const id of ["ana-1", "ana-2", "ana-3"]) first.remove(id);
    await vi.waitFor(() => expect(Object.keys(JSON.parse(readFileSync(join(dir, "deleted-conversations.json"), "utf8")) as object)).toEqual(["ana-2", "ana-3"]));
    expect(open(2).owners.personOf("ana-3")).toBe("p_ana");
  });

  it("reads a damaged file as nobody's", () => {
    writeFileSync(join(dir, "deleted-conversations.json"), "{");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(open().owners.personOf("ana-1")).toBeNull();
    vi.restoreAllMocks();
  });
});
