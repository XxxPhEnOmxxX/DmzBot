// The audit of a bot its maker deleted (decisions.md#registro-do-bot-apagado-para-quem-criou, 2026-12-18-07): whoever
// made the bot still reads the whole line of what it did, and the administrator and everybody else read it masked.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { decisionFileFor, type DecisionRow } from "../decision-log.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let ana: string, rui: string;
let botId: string, threadId: string;

const SUMMARY = "synthetic summary 4c1e";
const RULE = "outside-turn:synthetic-rule";

const audit = async (cookie: string): Promise<Record<string, unknown>[]> => {
  const res = await server.answer("GET", "/api/decisions", cookie);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body.decisions as Record<string, unknown>[]).filter((row) => row.tool === "SyntheticTool");
};

beforeAll(async () => {
  server = await startIdentityServer();
  // Ana administers the server; Rui is a member who may make bots and read the audit, and nothing else.
  ana = server.ownerCookie();
  rui = server.cookieFor(["bots.create", "audit.view"]);
  const made = await server.answer("POST", "/api/bots", rui, {}, { name: "Rui's bot" });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  botId = (made.body.bot as { id: string }).id;
  const task = await server.answer("POST", `/api/bots/${botId}/tasks`, rui, {}, { title: "Alone" });
  expect(task.status, JSON.stringify(task.body)).toBeLessThan(300);
  threadId = (task.body.task as { threadId: string }).threadId;
  // The line the bot's decision left in Rui's private conversation.
  await server.restart((dataDir) => {
    const file = decisionFileFor(dataDir, new Date());
    mkdirSync(dirname(file), { recursive: true });
    const row: DecisionRow = { at: new Date().toISOString(), threadId, botId, requestId: "r1", tool: "SyntheticTool", summary: SUMMARY, rule: RULE, decision: "auto-denied", source: "routine" };
    appendFileSync(file, JSON.stringify(row) + "\n");
  });
  // Deleting waits out a turn that is still running.
  for (let tries = 0; ; tries++) {
    const res = await server.answer("DELETE", `/api/bots/${botId}`, rui);
    if (res.status === 200) break;
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(tries).toBeLessThan(100);
    await new Promise((done) => setTimeout(done, 200));
  }
}, 180_000);
afterAll(async () => { await server?.stop(); });

describe("the audit line of a bot its maker deleted", () => {
  it("is read whole by the person who made the bot", async () => {
    const rows = await audit(rui);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ botId, threadId, rule: RULE, summary: SUMMARY });
  });

  it("is read masked by the administrator: a private bot, no conversation, no rule, no words", async () => {
    const rows = await audit(ana);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ botId: "private", threadId: "", tool: "SyntheticTool" });
    for (const words of ["rule", "summary", "summaryCode", "summaryParams", "requestId"]) expect(rows[0]).not.toHaveProperty(words);
    expect(JSON.stringify(rows)).not.toContain(SUMMARY);
  });
});
