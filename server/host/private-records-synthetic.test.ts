// What the usage file and the audit name for a reader on a server (2026-12-16-11): the bot's own setup answers keep their
// id, which names no conversation of anyone; a person's private chat and a deleted bot's records stay masked.
import { describe, expect, it } from "vitest";

import { VisibleSet } from "../bot-visibility.ts";
import type { DecisionRow } from "../decision-log.ts";
import { judgeRoute } from "../identity/route-gate.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { UsageRow } from "../usage-ledger.ts";
import { createPrivateRecords } from "./private-records.ts";

const shared = { id: "shared", threadId: "t-ana", tasks: [{ threadId: "t-ana" }] };
const anas = { id: "anas", threadId: "t-own", visibility: { people: ["person-ana"] }, defaultBot: { person: "person-ana" } };
const records = createPrivateRecords({ card: () => undefined,
  visibleFor: () => new VisibleSet([shared, anas], [], { kind: "member", person: "person-bia", manages: true }, undefined,
    { of: (threadId) => (threadId === "t-ana" || threadId === "t-own" ? "member:person-ana" as const : "member:nobody" as const), person: "person-bia" }),
  botExists: (id) => id !== "gone",
  routine: () => undefined,
});
const AUTH = {} as RequestAuth;
const row = (botId: string, threadId: string) => ({ at: "2026-12-17T00:00:00.000Z", botId, botName: botId, threadId, instanceId: "claude", driverKind: "claudeAgent", model: "m", input: 1, output: 1, costUsd: 0, trigger: { kind: "bot" } }) as unknown as UsageRow;
const SETUP = "setup-suggestions-0b7b2f6e-2f9b-4a55-9a1d-4f0d6c1f0a11";

describe("usage rows on a server", () => {
  it("names the setup answers of a bot the reader sees", () => {
    expect(records.usageRow(AUTH)(row("shared", SETUP))).toMatchObject({ botId: "shared", threadId: SETUP });
  });

  it("keeps another person's conversations and own DmzBot masked, their setup answers included", () => {
    expect(records.usageRow(AUTH)(row("shared", "t-ana")).threadId).toBe("");
    expect(records.usageRow(AUTH)(row("anas", SETUP))).toMatchObject({ botId: "private", threadId: "" });
  });

  it("keeps the other one-off calls masked, which are made out of somebody's conversation", () => {
    for (const threadId of ["memory-1", "suggested-reply-1", "setup-suggestions-t-ana", "unknown"]) {
      expect(records.usageRow(AUTH)(row("shared", threadId)).threadId).toBe("");
    }
  });

  it("is read only with usage.manage", () => {
    const caller = (permissions: "usage.manage"[]) => ({ kind: "person" as const, permissions: new Set(permissions), credential: "browser" as const });
    expect(judgeRoute("GET", "/api/usage.csv", caller([]))).toMatchObject({ allow: false, status: 403 });
    expect(judgeRoute("GET", "/api/usage.csv", caller(["usage.manage"])).allow).toBe(true);
  });
});

describe("the audit of a deleted bot", () => {
  it("stays masked: whose its conversation was is gone with it", () => {
    const decision = { botId: "gone", threadId: "t-deleted", rule: "composio", summary: "sent a mail", tool: "gmail" } as unknown as DecisionRow;
    const read = records.decisionRow(AUTH)(decision) as unknown as Record<string, unknown>;
    expect(read).toMatchObject({ botId: "private", threadId: "" });
    expect(read).not.toHaveProperty("summary");
    expect(read).not.toHaveProperty("rule");
  });
});
