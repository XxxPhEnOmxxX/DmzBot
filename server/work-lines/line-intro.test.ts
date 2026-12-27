import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { lineIntro } from "./line-intro.ts";
import { openWorkLines } from "./lines.ts";

const cleanups: Array<() => void> = [];
afterEach(() => { for (const clean of cleanups.splice(0).reverse()) clean(); });

function world() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-line-intro-")), clock = { now: Date.UTC(2026, 11, 27, 9) };
  const lines = openWorkLines(dir, { now: () => clock.now });
  cleanups.push(() => { lines.close(); rmSync(dir, { recursive: true, force: true }); });
  const line = (bot: string) => lines.lineFor({ bot, origin: "item", source: "ch", ref: "k".repeat(43) }).id;
  return { lines, clock, line };
}

it("says nothing in a line's first session, nor in a conversation that is of none", () => {
  const { lines, line } = world();
  lines.openSession(line("a"), "t1");
  expect([lineIntro(lines, "t1"), lineIntro(lines, "other")]).toEqual(["", ""]);
});

it("tells how the last three ended, newest first, and leaves out the ones still open", () => {
  const { lines, clock, line } = world(), id = line("a");
  for (const [at, outcome] of (["done", "failed", "cancelled", "done"] as const).entries()) {
    lines.openSession(id, `t${at}`);
    clock.now += 3_600_000;
    lines.endSession(`t${at}`, outcome);
  }
  lines.openSession(id, "open");
  lines.openSession(id, "now");
  const said = lineIntro(lines, "now").split("\n").filter((one) => one.startsWith("- "));
  expect(said).toEqual([
    "- 2026-12-27 12:00 to 2026-12-27 13:00 UTC: done",
    "- 2026-12-27 11:00 to 2026-12-27 12:00 UTC: cancelled",
    "- 2026-12-27 10:00 to 2026-12-27 11:00 UTC: failed",
  ]);
});

it("tells a session that got the conversation from another bot how that one ended, and nothing of its other sessions", () => {
  const { lines, clock, line } = world();
  lines.openSession(line("a"), "older");
  clock.now += 60_000;
  lines.endSession("older", "failed");
  lines.openSession(line("a"), "first");
  clock.now += 60_000;
  lines.openSession(line("b"), "second", "first");
  lines.endSession("first", "handed-over", line("b"));
  const said = lineIntro(lines, "second");
  expect(said).toContain("- 2026-12-27 09:01 to 2026-12-27 09:02 UTC: handed over");
  expect(said).not.toContain("failed");
});
