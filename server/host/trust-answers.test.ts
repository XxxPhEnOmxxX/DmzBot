import { mkdtempSync, rmSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { flushDecisionLog, readDecisions, withDecisionActor } from "../decision-log.ts";
import { createTrustAnswers, type TrustAnswerDeps } from "./trust-answers.ts";

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "trust-answers-")); });
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

function answers(outcome: "allowed-once" | "rejected" | "unavailable") {
  const card = { requestId: "r1", tool: "memory_log", subtitle: "memory_log\n{ \"text\": \"the client's numbers\" }", heldAction: { tool: "memory_log" } };
  return createTrustAnswers({
    store: {
      messagesFor: () => [{ id: "m1", card }] as never,
      bot: () => ({ id: "b", name: "Clive" }) as never,
      botByThread: () => ({ id: "b", name: "Clive" }) as never,
      patchMessage: () => null as never,
    },
    dataDir,
    teamMemoryRequests: { resolve: () => null },
    outboundRequests: {} as TrustAnswerDeps["outboundRequests"],
    heldActions: { resolve: () => ({ ok: true, outcome }) },
  });
}
const response = () => ({ writeHead: () => undefined, setHeader: () => undefined, end: () => undefined }) as unknown as ServerResponse;
const rows = async () => { await flushDecisionLog(dataDir); return readDecisions(dataDir, 10); };

describe("the answer to a held card (2026-12-13-13)", () => {
  it("records the yes and the no of the person, with who answered and without what the card showed", async () => {
    const actor = { kind: "session", sessionId: "s1", label: "Ana" } as const;
    withDecisionActor(actor, () => answers("allowed-once").resolveAndSendTrust(response(), "t", "r1", "allow"));
    withDecisionActor(actor, () => answers("rejected").resolveAndSendTrust(response(), "t", "r1", "deny"));
    const written = await rows();
    expect(written).toMatchObject([
      { threadId: "t", requestId: "r1", botId: "b", botName: "Clive", tool: "memory_log", decision: "user-approved", source: "user", actor },
      { decision: "user-denied", source: "user", actor },
    ]);
    expect(JSON.stringify(written)).not.toContain("numbers");
  });

  it("records nothing for a card that could no longer be answered", async () => {
    answers("unavailable").resolveAndSendTrust(response(), "t", "r1", "allow");
    expect(await rows()).toEqual([]);
  });
});
