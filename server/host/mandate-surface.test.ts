// What a turn's trigger_info is told of one automation's unattended work, by the level its person sees it at (2026-12-13-10 F6).
import { describe, expect, it } from "vitest";

import type { RoutineRun } from "../routines.ts";
import { createMandateSurface, type MandateSurfaceDeps } from "./mandate-surface.ts";

const subject = { kind: "routine" as const, id: "r1" };
const surface = createMandateSurface({
  routines: () => [{ id: "r1", botId: "bot", createdBy: "p_ana" }], webhooks: () => [], apps: () => null,
  runs: () => [{ id: "run-1", routineId: "r1", createdBy: "p_marta", status: "completed", output: "OUTPUT-HIDDEN", scheduledFor: 1 } as unknown as RoutineRun],
  log: { events: () => [{ at: 1, type: "mandate-refused", subject, cls: "delete", tool: "TOOL-HIDDEN", source: "mcp:SOURCE-HIDDEN", reason: "outside-mandate", needsAttention: false, count: 3 }] },
  mandates: { pendings: () => [{ id: "p1", subject, state: "waiting", cls: "send-pay", tool: "TOOL-HIDDEN", target: "TARGET-HIDDEN", reason: "outside-mandate", responsible: "p_ana", at: 1, expiresAt: 2 }] },
  turns: {}, authority: {}, store: {},
} as unknown as MandateSurfaceDeps);

describe("trigger_info's follow-up", () => {
  it("is the two counts to who sees the automation only in summary: no tool, target, source, reason or answer", () => {
    expect(surface.followUp("r1", () => ({ person: "p_marta", summary: true, sees: () => false }))).toEqual({ waiting: 1, refused: 3 });
  });

  it("is nothing where the turn has nobody to tell", () => {
    expect(surface.followUp("r1", () => null)).toBeNull();
  });

  it("lists what waits and was refused to who sees it whole, with their own unlisted results", () => {
    const told = surface.followUp("r1", () => ({ person: "p_marta", summary: false, sees: () => false }));
    expect(told).toMatchObject({ results: [{ status: "completed", answer: "OUTPUT-HIDDEN" }] });
    expect(JSON.stringify(told)).not.toContain("TARGET-HIDDEN");
  });
});
