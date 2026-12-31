// Which lines of work hold what a group said through its triggers (spec 2026-12-27-99, section 5; U3): what the term and
// deleting the group take.
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openWorkLines, type WorkLines } from "../work-lines/lines.ts";
import { createTriggerLines } from "./messenger-trigger-lines.ts";

let dir: string, lines: WorkLines;
const refOf = (space: string, id: string) => createHash("sha256").update(`${space} ${id}`).digest("base64url");
const open = (bot: string, origin: string, source: string, place: string, thread: string) =>
  lines.startSession({ bot, origin: origin as never, source, ref: refOf("trigger-line", place), label: null }, thread).id;
const kept = () => createTriggerLines({ lines: { registry: () => lines, refusal: () => new Error("no lines") }, bots: () => [{ id: "orders" }, { id: "desk" }], refOf });
const threads = (found: ReturnType<ReturnType<typeof kept>["all"]>) => found.flatMap(({ bot, sessions }) => sessions.map(({ thread }) => `${bot}/${thread}`)).sort();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-trigger-lines-"));
  lines = openWorkLines(dir);
  open("orders", "group", "messenger-trigger:word", "sales", "a");
  // A trigger that was removed since: its line stays, and still holds what was said.
  open("desk", "group", "messenger-trigger:gone", "sales", "b");
  open("orders", "group", "messenger-trigger:word", "site", "c");
  open("orders", "group", "messenger-trigger:down:fell", "front", "down");
  // Of a channel that was removed since: what it says stays, however long ago.
  open("desk", "group", "messenger-trigger:down:gone", "removed", "old");
  // The group's own line and a demand's are not a trigger's, whatever their reference says.
  open("orders", "group", "messenger:office", "sales", "own");
  open("orders", "group", "demands", "sales", "demand");
});
afterEach(() => { lines.close(); rmSync(dir, { recursive: true, force: true }); });

describe("the lines of the triggers of a group", () => {
  it("are those of every bot, also of a trigger that is no more, and of no other place", () => {
    expect(threads(kept().ofGroup("sales"))).toEqual(["desk/b", "orders/a"]);
    expect(threads(kept().ofGroup("front")), "a channel that fell is no group").toEqual([]);
  });

  it("are, of all groups, every one but those of a channel that fell", () => {
    expect(threads(kept().all())).toEqual(["desk/b", "orders/a", "orders/c"]);
  });

  it("cannot be told without the registry: deleting is refused, and a pass finds nothing", () => {
    const none = createTriggerLines({ lines: { registry: () => null, refusal: () => new Error("no lines") }, bots: () => [{ id: "orders" }], refOf });
    expect(() => none.ofGroup("sales")).toThrow("no lines");
    expect(none.all()).toEqual([]);
  });
});
