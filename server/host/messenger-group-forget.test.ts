// Deleting a group (spec 2026-12-27-96, U2): the order of it, and what stays when a part fails.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openMessengers, type MessengerDb } from "../messengers/db.ts";
import { createGroupBlocks } from "../messengers/group-blocks.ts";
import { MessengerError } from "../identity/messengers.ts";
import { createGroupForget } from "./messenger-group-forget.ts";

let channels: MessengerDb, steps: string[], state: "active" | "out", leaves: boolean, down: boolean, erasing: () => Promise<void>, dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-group-forget-")); channels = openMessengers(dir); steps = []; state = "active"; leaves = true; down = false; erasing = async () => {};
  channels.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES ('sales', 'office', ?, 'group', x'00', 1), ('other', 'office', ?, 'group', x'00', 1)").run(channels.refOf("c", "sales"), channels.refOf("c", "other"));
  // What a connection asks to know whether it may keep a group's keys on disk (messengers/intake.ts, keeps).
  for (const group of ["sales", "other"]) channels.db.prepare("INSERT INTO group_ids (channel, ref, conversation) VALUES ('office', ?, ?)").run(channels.refOf("c", group), group);
  for (const group of ["sales", "other"]) channels.db.prepare("INSERT INTO group_members (conversation, ref, label, sealed, last_at) VALUES (?, ?, 1, x'00', 1)").run(group, channels.refOf("m", group));
  // Where its messages went in the lines (group-blocks.ts).
  for (const group of ["sales", "other"]) createGroupBlocks(channels.db).keep(group, `thread-${group}`, "messenger-a", [{ ref: channels.refOf("m", group), position: 1, quoted: false, at: 1 }]);
});
afterEach(() => { channels.close(); rmSync(dir, { recursive: true, force: true }); });
const kept = () => ["conversations", "group_members", "group_ids", "group_blocks"].map((table) => channels.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);
const forgetter = () => createGroupForget({
  store: channels,
  groups: { group: () => ({ state }) as never, forget: (by, group) => { steps.push(`decision ${group} by ${by}`); } },
  leave: async () => { steps.push("leave"); return leaves; }, later: () => { steps.push("later"); return down; }, out: () => { steps.push("out"); state = "out"; },
  empty: () => { steps.push("queue"); }, erase: async (group, by) => { steps.push(`conversations ${group} for ${by}`); await erasing(); },
});

describe("deleting a group", () => {
  it("has the bot leave before anything goes, and takes all of it, leaving another as it was", async () => {
    await forgetter()("sales", "ana");
    expect(steps).toEqual(["leave", "out", "queue", "conversations sales for ana", "decision sales by ana"]);
    expect(kept()).toEqual([1, 1, 1, 1]);
  });

  it("deletes nothing while the service keeps the bot in the group", async () => {
    leaves = false;
    await expect(forgetter()("sales", "ana")).rejects.toEqual(new MessengerError("leave"));
    expect(steps).toEqual(["leave", "later"]);
    expect(kept()).toEqual([2, 2, 2, 2]);
  });

  it("takes all of it at once while the channel is down, with the leaving written down first", async () => {
    [leaves, down] = [false, true];
    await forgetter()("sales", "ana");
    expect(steps).toEqual(["leave", "later", "out", "queue", "conversations sales for ana", "decision sales by ana"]);
    expect(kept()).toEqual([1, 1, 1, 1]);
  });

  it("asks nothing of the service of a group the bot is out of", async () => {
    state = "out";
    await forgetter()("sales", "ana");
    expect(steps[0]).toBe("queue");
  });

  it("keeps the group while a conversation of it could not go, so it can be asked again", async () => {
    erasing = async () => { throw new Error("still working"); };
    await expect(forgetter()("sales", "ana")).rejects.toThrow("still working");
    expect(steps).not.toContain("decision sales by ana");
    expect(kept()).toEqual([2, 2, 2, 2]);
    erasing = async () => {};
    await forgetter()("sales", "ana");
    expect(kept()).toEqual([1, 1, 1, 1]);
  });
});
