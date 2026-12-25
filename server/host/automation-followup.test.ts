// What the bot's trigger_info says of unattended work (2026-12-14-28): what was refused and what waits, never a
// conversation, and what is acted on only to the responsible.
import { describe, expect, it } from "vitest";

import { followUpOf } from "./automation-followup.ts";
import type { WorkLine } from "./automation-log.ts";
import type { PendingAction } from "./mandate-store.ts";

const ANA = "p_ana", MARCOS = "p_marcos";
const line = (type: WorkLine["type"], at: number, more: Partial<WorkLine> = {}): WorkLine =>
  ({ at, type, subject: { kind: "routine", id: "r1" }, threadId: "t-secret", cls: "delete", tool: "remove_row", reason: "outside-mandate", needsAttention: true, count: 2, ...more });
const pending: PendingAction = {
  id: "p1", botId: "bot", threadId: "t-secret", generation: "g", cls: "send-pay", tool: "send_mail", target: "boss@example.com",
  subject: { kind: "routine", id: "r1" }, responsible: MARCOS, reason: "outside-mandate", state: "waiting", at: 1_000, expiresAt: 61_000,
};
const records = { events: [line("mandate-refused", 3_000), line("mandate-answered", 4_000), line("gate-refused", 2_000, { tool: "POST /api/internal/x" }), line("mandate-refused", 9_000, { subject: { kind: "routine", id: "r2" } })], pendings: [pending, { ...pending, id: "p0", state: "refused" as const }] };

describe("followUpOf", () => {
  it("gives the refusals newest first and what waits, with the target to its responsible", () => {
    expect(followUpOf("r1", MARCOS, records)).toEqual({
      waiting: [{ what: "send-pay", tool: "send_mail", reason: "outside-mandate", since: "1970-01-01T00:00:01.000Z", until: "1970-01-01T00:01:01.000Z", yours: true, target: "boss@example.com" }],
      refused: [
        { what: "delete", tool: "remove_row", reason: "outside-mandate", at: "1970-01-01T00:00:03.000Z", times: 2 },
        { what: "delete", reason: "outside-mandate", at: "1970-01-01T00:00:02.000Z", times: 2 },
      ],
    });
  });

  it("keeps the target and the conversation from anyone else", () => {
    const out = followUpOf("r1", ANA, records)!;
    expect(out.waiting[0]).toMatchObject({ yours: false });
    expect(JSON.stringify(out)).not.toMatch(/t-secret|boss@/);
  });

  it("is nothing when nothing waits or was refused", () => {
    expect(followUpOf("r3", MARCOS, records)).toBeNull();
  });
});
