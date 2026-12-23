// The decision log keeps a signed address whole for its CSV; what a screen reads has the signature masked.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { ownerTestSession } from "../testing/session.ts";

const dataDir = mkdtempSync(join(tmpdir(), "dmz-status-decisions-"));
vi.stubEnv("DMZ_DATA_DIR", dataDir);

const SIGNATURE = "Synthetic%2FValue9";
const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123";
const COMMAND = `curl "https://files.example/a.csv?expires=60&signature=${SIGNATURE}" -H "x-api-key: ${KEY}" --password hunter2-synthetic --token synthetic-token-42`;
const SECRETS = [KEY, "hunter2-synthetic", "synthetic-token-42"];
const MASKED = `signature=«redacted ${SIGNATURE.length} chars»`;

let server: ReturnType<typeof createServer>;
let base = "";

beforeAll(async () => {
  const { DATA_DIR } = await import("../config.ts");
  expect(DATA_DIR).toBe(dataDir);
  const { appendDecision, flushDecisionLog } = await import("../decision-log.ts");
  const { createStatusRoutes } = await import("./status.ts");
  const { dispatchRoutes } = await import("./table.ts");
  const { json, readBody } = await import("../harness/http.ts");
  appendDecision(dataDir, { threadId: "t1", requestId: "r1", botId: "b1", botName: "Scout", tool: "Bash", summary: COMMAND, decision: "user-approved", source: "user" });
  await flushDecisionLog(dataDir);
  const at = new Date().toISOString();
  mkdirSync(join(dataDir, "events"), { recursive: true });
  writeFileSync(join(dataDir, "events", "t1.ndjson"), [
    { eventId: "e1", provider: "claude", threadId: "t1", turnId: "turn", createdAt: at, type: "item.started", itemType: "tool", itemId: "i1", title: "Bash" },
    { eventId: "e2", provider: "claude", threadId: "t1", turnId: "turn", createdAt: at, type: "item.completed", itemType: "tool", itemId: "i1", ok: true },
  ].map((row) => `${JSON.stringify(row)}\n`).join(""));
  const routes = [createStatusRoutes({
    staticDir: null, adminActivityRecording: () => true,
    store: { bot: (id: string) => (id === "b1" ? { id, threadId: "t1" } : undefined), tasks: () => [] },
  } as never)];
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: ownerTestSession(), json, readBody });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server?.close();
  vi.unstubAllEnvs();
  await removeTempDir(dataDir);
});

const read = async (path: string) => (await fetch(base + path)).text();

it.each(["/api/admin-activity?what=approvals", "/api/bots/b1/activity", "/api/decisions"])("%s masks the signature", async (path) => {
  const body = await read(path);
  expect(body).toContain(MASKED);
  for (const value of [SIGNATURE, ...SECRETS]) expect(body).not.toContain(value);
});

it("the bot's activity puts the masked command on the run it let through", async () => {
  const { rows } = JSON.parse(await read("/api/bots/b1/activity")) as { rows: Array<{ outcome: string; summary?: string }> };
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ outcome: "ran", summary: expect.stringContaining(MASKED) });
});

it.each(["/api/admin-activity.csv?what=approvals", "/api/decisions.csv"])("%s keeps the address whole, and a password, key and token masked", async (path) => {
  const body = await read(path);
  expect(body).toContain(`signature=${SIGNATURE}`);
  for (const value of SECRETS) expect(body).not.toContain(value);
});
