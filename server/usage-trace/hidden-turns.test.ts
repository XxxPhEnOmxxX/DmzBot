import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import type { UsageRow } from "../usage-ledger.ts";
import type { LiveTurnView } from "./recorder.ts";
import { createTraceService } from "./service.ts";

const T0 = Date.UTC(2026, 9, 22, 9, 0, 0);
const DAY = 86_400_000;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const turn = (threadId: string, turnId: string | undefined, extra: Partial<UsageRow> = {}): UsageRow => ({
  at: new Date(T0 + 5_000).toISOString(), ...(turnId ? { turnId, startedAt: new Date(T0).toISOString(), endedAt: new Date(T0 + 5_000).toISOString() } : {}),
  botId: "b", botName: "B", threadId, instanceId: "claude", driverKind: "claude", model: "m", input: 10, output: 1, costUsd: 0.1, trigger: { kind: "owner" }, ...extra,
});

async function listed(rows: UsageRow[], page = { offset: 0, limit: 50 }, live: LiveTurnView[] = []) {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-hidden-turns-"));
  dirs.push(dataDir);
  mkdirSync(join(dataDir, "usage"));
  writeFileSync(join(dataDir, "usage", "2026-10.jsonl"), rows.map((row) => `${JSON.stringify(row)}\n`).join(""));
  const service = createTraceService({ dataDir, recorder: { liveTurns: () => live }, liveBot: () => null, messages: () => [], now: () => T0 + DAY });
  return service.list({ from: new Date(T0 - 1_000), to: new Date(T0 + 60_000) }, page, (threadId) => threadId.startsWith("mine"));
}

it("counts the turns the reader may not see, and says nothing else of them", async () => {
  const list = await listed([turn("mine", "m1"), turn("SECRET-1", "s1"), turn("SECRET-1", "s2"), turn("SECRET-2", "s3")]);
  expect(list.roots).toHaveLength(1);
  expect(list.hidden).toBe(3);
  expect(list.totals).toMatchObject({ input: 10, costUsd: 0.1 });
  expect(JSON.stringify(list)).not.toContain("SECRET");
});

it("counts a hidden turn inside a run the reader sees, with everything under it", async () => {
  const list = await listed([
    turn("mine", "m1"), turn("other", "o1", { parent: { threadId: "mine", turnId: "m1" } }),
    turn("mine-too", "m2", { parent: { threadId: "other", turnId: "o1" } }), turn("mine", "m3", { parent: { threadId: "mine", turnId: "m1" } }),
  ]);
  expect(list.roots).toHaveLength(1);
  expect(list.hidden).toBe(2);
});

it("counts the whole period on every page, and only the period", async () => {
  const rows = [turn("mine", "m1"), turn("mine", "m2"), turn("other", "o1"), turn("other", "o2", { startedAt: new Date(T0 - DAY).toISOString() })];
  expect((await listed(rows, { offset: 0, limit: 1 })).hidden).toBe(1);
  expect((await listed(rows, { offset: 1, limit: 1 })).hidden).toBe(1);
});

it("leaves out side jobs, which are in no conversation, and a turn still running, which would tell that someone is at work", async () => {
  const running: LiveTurnView = { threadId: "other", turnId: "live", provider: "claudeAgent", startedAt: T0, spans: [] };
  const ended: LiveTurnView = { ...running, turnId: "unbooked", endedAt: T0 + 1_000, status: "ok" };
  expect((await listed([turn("status-reply-1", undefined, { trigger: { kind: "bot" } })], undefined, [running, ended])).hidden).toBe(0);
});
