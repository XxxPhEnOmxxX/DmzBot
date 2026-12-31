// The measure of 2026-12-27-89 T2, offline: the live tier's server with the fake Claude CLI in the model's place.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";

import { measureCapabilityChange, medians, type Measure } from "./bench-capability-change.ts";

const FAKE_CLI = fileURLToPath(new URL("../server/testing/fake-claude-cli.ts", import.meta.url));

function options(more: Partial<Measure> = {}): Measure {
  const dir = mkdtempSync(join(tmpdir(), "bench-change-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return {
    out: join(dir, "out.json"), length: "short", reps: 1, model: "claude-sonnet-5-5", budgetUsd: 1,
    // 2.1.267 is the first CLI that takes a changed tool list into the same conversation.
    instance: { instanceId: "claude", driver: "claudeAgent", model: "claude-sonnet-5-5", config: { cli: FAKE_CLI }, environment: { FAKE_CLAUDE_VERSION: "2.1.270" } },
    passEnv: [], pollMs: 50, settleMs: 100, ...more,
  };
}

describe("measuring a capability change in the middle of a conversation", () => {
  it("restarts the engine on the turn after a change and on no other, and writes what each turn cost", async () => {
    const asked = options();
    const measured = await measureCapabilityChange(asked);
    expect(measured.rows.map((row) => [row.label, row.start.how])).toEqual([
      ["1 start", "cold"], ["2 no change", "warm"], ["3 one change", "cold"], ["4 three changes", "cold"], ["5 no change again", "warm"],
    ]);
    expect(measured.spentUsd).toBeGreaterThan(0);
    expect(JSON.parse(readFileSync(asked.out, "utf8"))).toEqual(measured);
  }, 90_000);

  it("fills a long conversation before the change", async () => {
    const measured = await measureCapabilityChange(options({ length: "long", longTokens: 400 }));
    expect(measured.rows.map((row) => row.label)).toEqual(["1 start", "load", "load", "load", "2 no change", "3 one change", "4 three changes", "5 no change again"]);
  }, 90_000);

  it("stops at the turn after the ceiling is passed, inside a repetition too", async () => {
    const measured = await measureCapabilityChange(options({ reps: 3, budgetUsd: 0.001 }));
    expect(measured.rows.map((row) => row.label)).toEqual(["1 start"]);
  }, 90_000);

  it("starts no further repetition that would pass the ceiling", async () => {
    const measured = await measureCapabilityChange(options({ reps: 3, budgetUsd: 0.08 }));
    expect(new Set(measured.rows.map((row) => row.rep))).toEqual(new Set([0]));
  }, 90_000);

  it("reports the median of each turn over the repetitions", () => {
    const row = (rep: number, costUsd: number) => ({ rep, label: "1 start", fresh: rep, written: rep * 10, read: rep * 100, output: 1, costUsd, steps: 1, start: { how: "cold", sendToFirstTokenMs: rep * 1000 }, wallMs: 1 });
    expect(medians([row(1, 0.1), row(2, 0.5), row(3, 0.2)])).toEqual([
      { label: "1 start", n: 3, fresh: 2, written: 20, read: 200, costUsd: 0.2, firstTokenMs: 2000 },
    ]);
  });
});
