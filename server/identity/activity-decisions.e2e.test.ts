// A bot's activity lists decisions, with their words, only from conversations the reader sees (2026-12-17-25):
// bots.manage, the administrator included, opens no other person's private one.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { decisionFileFor, type DecisionRow } from "../decision-log.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let admin: string, ana: string, bia: string, manager: string;
let botId: string;

async function chat(cookie: string): Promise<string> {
  const made = await server.answer("POST", `/api/bots/${botId}/tasks`, cookie, {}, {});
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return (made.body.task as { threadId: string }).threadId;
}

async function activity(cookie: string, query = ""): Promise<string[]> {
  const res = await server.answer("GET", `/api/bots/${botId}/activity${query}`, cookie);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body.rows as { summary?: string }[]).map((row) => row.summary ?? "").sort();
}

beforeAll(async () => {
  server = await startIdentityServer();
  admin = server.ownerCookie();
  ana = server.cookieFor(["bots.create"]);
  bia = server.cookieFor([]);
  manager = server.cookieFor(["bots.manage"]);
  // Ana's own bot, shared with everyone.
  const made = await server.answer("POST", "/api/bots", ana, {}, { name: "Vera" });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  botId = (made.body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${botId}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
  const room = await server.answer("POST", "/api/groups", admin, {}, { name: "Sala", memberIds: [botId] });
  expect(room.status, JSON.stringify(room.body)).toBeLessThan(300);
  const [anaChat, anaGone, biaChat, managerChat, managerGone] = [await chat(ana), await chat(ana), await chat(bia), await chat(manager), await chat(manager)];
  for (const [cookie, gone] of [[ana, anaGone], [manager, managerGone]] as const) {
    expect((await server.answer("DELETE", `/api/bots/${botId}/tasks/${gone}`, cookie)).status).toBe(200);
  }
  // Oldest first: Ana's are the newest, so a cut made before the filter would leave the others an empty page.
  const rows: [threadId: string, summary: string][] = [
    ["", "no conversation"], ["", "own, no conversation"], [(room.body.group as { threadId: string }).threadId, "room"], [managerChat, "manager's"],
    ["0f0f0f0f-gone-and-unknown", "nobody's"], [managerGone, "manager's deleted"], [biaChat, "bia's"], [anaGone, "ana's deleted"], [anaChat, "ana's"],
  ];
  await server.restart((dataDir) => {
    const file = decisionFileFor(dataDir, new Date());
    mkdirSync(dirname(file), { recursive: true });
    rows.forEach(([threadId, summary], index) => {
      // Only the last of the two of no conversation records who acted: the manager.
      const actor = summary === "own, no conversation" ? { kind: "session" as const, sessionId: "gone", label: "Manager", email: "person3@example.test" } : undefined;
      const row: DecisionRow = { ...(actor ? { actor } : {}), summaryCode: "secret.code", summaryParams: { detail: summary }, rule: "outside-turn:gmail", at: new Date(Date.now() - (rows.length - index) * 1000).toISOString(), threadId, botId, requestId: `r${index}`, tool: "Bash", summary, decision: "auto-denied", source: "routine" };
      appendFileSync(file, JSON.stringify(row) + "\n");
    });
  });
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("the decisions in a bot's activity", () => {
  it("are the reader's own conversations', deleted ones too, the rooms they read and those of no conversation", async () => {
    expect(await activity(manager)).toEqual(["", "manager's", "manager's deleted", "own, no conversation", "room"]);
    expect(await activity(admin)).toEqual(["", "", "room"]);
  });

  it("of no conversation keep when, which tool and what was decided, their words only for who is on record", async () => {
    const res = await server.answer("GET", `/api/bots/${botId}/activity`, admin);
    const bare = (res.body.rows as Record<string, unknown>[]).filter((row) => row.threadId === "");
    expect(bare).toHaveLength(2);
    for (const row of bare) {
      expect(row).toMatchObject({ tool: "Bash", outcome: "denied" });
      for (const words of ["summary", "summaryCode", "summaryParams", "rule", "requestId"]) expect(row).not.toHaveProperty(words);
    }
  });

  it("are cut to the limit only after what the reader may not see is left out", async () => {
    expect(await activity(manager, "?limit=1")).toEqual(["manager's deleted"]);
  });

  it("are the same for the bot's owner without bots.manage, their own deleted conversation included", async () => {
    expect(await activity(ana)).toEqual(["", "", "ana's", "ana's deleted", "room"]);
    expect((await server.answer("GET", `/api/bots/${botId}/activity`, bia)).status).toBe(403);
  });
});
