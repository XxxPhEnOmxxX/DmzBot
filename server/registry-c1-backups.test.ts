// Stage (c1) PR 12 tests (docs/design/threads-in-sqlite.md, sections 4 (c1) & 7):
// - readRegistryFolder materializes flipped folders read-only from registry.db (seq order, strips threadsIn, DM rooms untouched)
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { openRegistryDb, REGISTRY_DB } from "./registry-db.ts";
import { readRegistryFolder } from "./registry-folder.ts";

const scratch: string[] = [];
const makeDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-c1-backups-"));
  scratch.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

/** Builds a flipped folder: bots.json & groups.json carry threadsIn (no inline tasks), threads live in registry.db. */
function createFlippedFolder(options: { generation?: string } = {}): string {
  const dir = makeDir();
  const gen = options.generation ?? "7";
  writeFileSync(join(dir, "registry.generation"), `${gen}\n`);
  writeFileSync(join(dir, "bots.json"), JSON.stringify([
    { id: "bot-1", name: "Ada", threadId: "t-shared", threadsIn: { generation: Number(gen) } },
  ]));
  writeFileSync(join(dir, "groups.json"), JSON.stringify([
    { id: "dm-1", dm: true, memberIds: ["bot-1"] },
    { id: "room-1", name: "HQ", threadId: "r-1", memberIds: ["bot-1"], threadsIn: { generation: Number(gen) } },
  ]));

  const db = openRegistryDb(dir);
  try {
    db.exec(`INSERT OR REPLACE INTO registry_meta VALUES ('layout', 'rows'), ('generation', '${gen}')`);
    const ins = db.prepare("INSERT INTO threads (thread_id, owner_kind, owner_id, seq, record) VALUES (?, ?, ?, ?, ?)");
    // Insert out of seq order to prove materialization orders by seq.
    ins.run("t-second", "bot", "bot-1", 1, JSON.stringify({ threadId: "t-second", title: "Second Thread" }));
    ins.run("t-shared", "bot", "bot-1", 0, JSON.stringify({ threadId: "t-shared", title: "Shared Thread" }));
    ins.run("r-1", "group", "room-1", 0, JSON.stringify({ threadId: "r-1", title: "Room Thread" }));
  } finally {
    db.close();
  }

  return dir;
}

describe("readRegistryFolder materialization", () => {
  it("materializes flipped bots & rooms from registry.db in seq order, strips threadsIn, and leaves DM rooms untouched", () => {
    const dir = createFlippedFolder();
    const folder = readRegistryFolder(dir);

    expect(folder.materialized("bots")).toBe(true);
    expect(folder.materialized("rooms")).toBe(true);

    const bots = folder.records("bots") as { id: string; threadsIn?: unknown; tasks: { threadId: string; title: string }[] }[];
    expect(bots).toHaveLength(1);
    expect(bots[0]!.threadsIn).toBeUndefined();
    expect(bots[0]!.tasks.map((t) => t.threadId)).toEqual(["t-shared", "t-second"]);
    expect(folder.text("bots")).toContain("Shared Thread");
    expect(folder.text("bots")).toContain("Second Thread");
    expect(folder.text("bots")).not.toContain("threadsIn");

    const rooms = folder.records("rooms") as { id: string; dm?: boolean; threadsIn?: unknown; tasks?: { threadId: string }[] }[];
    expect(rooms[0]).toEqual({ id: "dm-1", dm: true, memberIds: ["bot-1"] });
    expect(rooms[1]!.threadsIn).toBeUndefined();
    expect(rooms[1]!.tasks?.map((t) => t.threadId)).toEqual(["r-1"]);
  });

  it("never creates registry.db when reading an unflipped folder", () => {
    const dir = makeDir();
    writeFileSync(join(dir, "bots.json"), JSON.stringify([{ id: "b1", tasks: [{ threadId: "t1" }] }]));
    const folder = readRegistryFolder(dir);
    expect(folder.materialized("bots")).toBe(false);
    expect(folder.records("bots")).toEqual([{ id: "b1", tasks: [{ threadId: "t1" }] }]);
    expect(existsSync(join(dir, REGISTRY_DB))).toBe(false);
  });

  it("throws loudly when records declare threadsIn but registry.db is missing", () => {
    const dir = makeDir();
    writeFileSync(join(dir, "bots.json"), JSON.stringify([{ id: "b1", threadsIn: { generation: 1 } }]));
    const folder = readRegistryFolder(dir);
    expect(() => folder.records("bots")).toThrow(/registry\.db is missing/);
    expect(() => folder.text("bots")).toThrow(/registry\.db is missing/);
  });
});
