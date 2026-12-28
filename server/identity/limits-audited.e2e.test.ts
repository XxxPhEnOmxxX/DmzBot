// Every change to what a bot may do leaves a line for who audits, on the real server (2026-12-28-04).
import { afterAll, beforeAll, expect, it } from "vitest";

import { BOT_AUDIT_FIELDS, LIMITS_RECORDED_ELSEWHERE } from "../admin-activity.ts";
import { BOT_SAFETY_FIELDS } from "../bot-safety-digest.ts";
import { CLOSED_WHEN_DAMAGED } from "../stored-limits.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
let server: IdentityServer, owner: string;
const ok = async (method: string, path: string, body?: unknown): Promise<Any> => {
  const answer = await server.answer(method, path, owner, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
  return answer.body;
};
beforeAll(async () => { server = await startIdentityServer(); owner = server.ownerCookie(); }, 120_000);
afterAll(async () => { await server?.stop(); });

const CHANGES: Any = {
  approvalMode: "ask", toolScope: { deny: ["native:Bash"] }, toolsOff: ["web"], composio: false, connectorTools: {}, connectorScopes: { apps: {} }, mcpServers: [],
  outbound: { policy: "ask" }, browser: false, browserProfile: "guest", computer: "off", helperModel: false, memoryEnabled: false, memoryUpkeep: false,
  memoryLearnAboutMe: false, voiceNotes: false, xResearch: false, teamFilesEdit: true, capabilityProfile: "support", alwaysAllow: ["Read"],
};

it("each one alone is a line that names it", async () => {
  const { bot } = await ok("POST", "/api/bots", { name: "Auditado", useDefaults: false });
  for (const [field, value] of Object.entries(CHANGES)) await ok("PATCH", `/api/bots/${bot.id}`, { [field]: value });
  await ok("PATCH", `/api/bots/${bot.id}`, { networkAllow: ["example.com"] });
  const lines = ((await ok("GET", "/api/admin-activity?what=bot&limit=200")).entries as Any[]).filter((row) => row.action === "bot.update");
  expect(Object.keys(CHANGES).filter((field) => !lines.some((row) => row.changed.includes(field)))).toEqual([]);
  expect(JSON.stringify(await ok("GET", "/api/identity/audit?limit=100"))).toContain("example.com");
}, 60_000);

it("has every limit there is, and saves each as soon as it changes", () => {
  const limits = Object.keys(CLOSED_WHEN_DAMAGED);
  expect(limits.filter((field) => ![...BOT_AUDIT_FIELDS, ...Object.keys(LIMITS_RECORDED_ELSEWHERE)].includes(field as never))).toEqual([]);
  expect(limits.filter((field) => !(BOT_SAFETY_FIELDS as readonly string[]).includes(field))).toEqual([]);
});
