// The summary of ADR 0027 is a list of what goes in: built field by field, so a new field is born outside it.
import { describe, expect, it } from "vitest";

import { automationSummary, runReceipt } from "./automation-summary.ts";

const kept = { id: "a1", name: "Ledger", botId: "bot", createdBy: "bia", createdAt: 1, updatedAt: 2, enabled: false, pausedReason: "author-inactive" };

describe("the summary of another person's automation", () => {
  it("says when a routine runs and how it goes, and nothing it says or reads", () => {
    const routine = {
      ...kept, botIds: ["bot", "other"], target: "bot", runOn: "computer", schedule: { type: "once", at: 5 }, durationMinutes: 30, nextRunAt: 5,
      unconfirmed: true, failureStreak: 2, noStartStreak: 3, weekRuns: { ok: 1, total: 2 }, skippedRuns: 1, lastSkippedAt: 4, heldFor: "owner-left",
    };
    const content = { prompt: "P", script: { code: "S" }, scriptRun: { output: "O" }, checks: [1], accounts: {}, attachments: [1], checkTrouble: "T", warning: "W",
      sourceThreadId: "t1", resultsThreadId: "t2", lastReportedThreadId: "t3", modelSelection: {}, deliver: {}, access: "read-and-draft", computer: {} };
    expect(automationSummary({ ...routine, ...content })).toEqual({ ...routine, contentHidden: true });
  });

  it("keeps a webhook's address, filter and sample out", () => {
    const hook = { ...kept, runOn: "computer", delivery: "post", lastReceivedAt: 3, deliveryCount: 4 };
    const content = { prompt: "P", endpointId: "E", payloadFilter: { a: "b" }, eventTypes: ["x"], verificationSample: { body: "B" }, preferredThreadId: "t" };
    expect(automationSummary({ ...hook, ...content })).toEqual({ ...hook, contentHidden: true });
  });

  it("names an app event and its state, without its account, settings or error texts", () => {
    const trigger = { ...kept, app: "slack", appName: "Slack", event: "E", eventName: "Message", delivery: "poll", received: 1, filtered: 2, lastEventAt: 3,
      skipped: { day: "d", dailyLimit: 1, queueFull: 0, expired: 0, tooMany: 0 } };
    const shown = automationSummary({
      ...trigger, prompt: "P", accountId: "A", accountLabel: "L", config: { channel: "C" }, filter: { text: "F" },
      remote: { state: "error", error: "X", triggerId: "R" }, problem: { kind: "error", text: "X", at: 9 },
    });
    expect(shown).toEqual({ ...trigger, remote: { state: "error" }, problem: { kind: "error", text: "", at: 9 }, contentHidden: true });
  });

  it("does not let a field added later through on its own, at the top or inside", () => {
    const shown = automationSummary({ ...kept, secretNewField: "NEW", remote: { state: "active", brandNew: "NEW" }, problem: { kind: "reconnect", at: 1, brandNew: "NEW" } });
    expect(JSON.stringify(shown)).not.toContain("NEW");
  });

  it("answers a started run with which it is and its state", () => {
    expect(runReceipt({ id: "r", routineId: "a1", botId: "bot", status: "queued", prompt: "P", output: "O", threadId: "t" }))
      .toEqual({ id: "r", routineId: "a1", botId: "bot", status: "queued" });
  });
});
