import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";

import { createLineHolds } from "./hold.ts";
import { openWorkLines, type LineOrigin } from "./lines.ts";

function world() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-line-holds-"));
  let lines = openWorkLines(dir);
  onTestFinished(() => { lines.close(); rmSync(dir, { recursive: true, force: true }); });
  const operators = new Set(["p_op", "p_two"]), roomHeld = new Set<string>(), released = vi.fn(), looked = vi.fn();
  const start = () => createLineHolds({
    registry: () => lines, lineOf: (thread) => { looked(thread); return lines.lineOfThread(thread)?.id ?? null; },
    roomHeld: ({ ref }) => roomHeld.has(ref!), anyRoomHeld: () => roomHeld.size > 0, operates: (_bot, person) => operators.has(person), released,
  });
  const open = (thread: string, origin: LineOrigin = "item", ref: string | null = null) => lines.startSession({ bot: "orders", origin, source: "ch", ref }, thread);
  return { events: (bot: string) => lines.eventsOf(bot), open, operators, roomHeld, released, looked, holds: start(), restart: () => { lines.close(); lines = openWorkLines(dir); return start(); } };
}

it("holds every conversation of a paused line and no other, and says nothing twice", () => {
  const { open, holds, looked } = world(), one = open("t1"), other = open("t2");
  expect([holds.heldLine("t1"), looked.mock.calls], "with nothing held, nothing is looked up").toEqual([null, []]);
  expect(holds.pause(one.id)).toBe(true);
  expect(holds.pause(one.id)).toBe(false);
  expect([holds.heldLine("t1"), holds.heldLine("t2"), holds.heldLine("t-none")]).toEqual(["paused", null, null]);
  expect(holds.held(other.id)).toBeNull();
  expect([holds.resume(one.id), holds.resume(one.id), holds.heldLine("t1")]).toEqual([true, false, null]);
});

it("has one operator at a time take a line over, and stays paused under it", () => {
  const { open, holds, released } = world(), { id } = open("t1");
  holds.pause(id);
  expect([holds.take(id, "p_op"), holds.take(id, "p_op"), holds.take(id, "p_two")]).toEqual(["taken", "same", "other"]);
  expect([holds.heldLine("t1"), holds.takenBy(id)]).toEqual(["taken", { person: "p_op", at: expect.any(Number) }]);
  expect([holds.giveBack(id), holds.giveBack(id), holds.heldLine("t1")]).toEqual([true, false, "paused"]);
  expect(released, "its caller says what follows").not.toHaveBeenCalled();
});

it("gives the line back to the bot once who took it no longer operates it, asked or not", () => {
  const { open, holds, operators, released, events } = world(), one = open("t1"), two = open("t2");
  holds.take(one.id, "p_op");
  holds.take(two.id, "p_op");
  operators.delete("p_op");
  expect(holds.heldLine("t1")).toBeNull();
  expect(released.mock.calls.map(([line]) => line.id)).toEqual([one.id]);
  holds.look();
  expect(released.mock.calls.map(([line]) => line.id)).toEqual([one.id, two.id]);
  expect(events("orders").filter(({ kind }) => kind === "returned").map(({ line, actor }) => [line, actor]), "by nobody").toEqual([[one.id, null], [two.id, null]]);
  operators.add("p_op");
  expect(holds.heldLine("t1"), "granted again, it does not come back").toBeNull();
});

it("keeps both across a restart, and goes with its line", () => {
  const { open, holds, restart } = world(), one = open("t1"), two = open("t2");
  holds.pause(one.id);
  holds.take(two.id, "p_op");
  const again = restart();
  expect([again.heldLine("t1"), again.heldLine("t2"), again.takenBy(two.id)?.person]).toEqual(["paused", "taken", "p_op"]);
});

it("reads a room's pause from the room itself", () => {
  const { open, holds, roomHeld } = world(), { id } = open("t1", "room", "hall");
  roomHeld.add("hall");
  expect([holds.heldLine("t1"), holds.held(id)]).toEqual(["paused", "paused"]);
});
