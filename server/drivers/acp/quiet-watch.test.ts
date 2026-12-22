// What the quiet watch makes of Qwen's log rows written before its notice is due, on a clock the test moves.
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { removeTempDir } from "../../testing/cleanup.ts";
import * as quietStatus from "./quiet-status.ts";
import { startAcpQuietWatch } from "./quiet-watch.ts";
import type { AcpSession, AcpTurn } from "./turn-state.ts";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-quiet-watch-"));
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.spyOn(quietStatus, "sampleProcessTree").mockResolvedValue({ cpuMs: 0, connections: 1 });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await removeTempDir(dir);
});

const LONG = "[WARN] [RETRY] Attempt 1 failed with status 429. Retrying after explicit delay of 18000000ms...";
const SHORT = "[WARN] [RETRY] Attempt 1 failed with status 429. Retrying after explicit delay of 2000ms...";

/** A watch on Qwen's session "own", at its default delays: a look every 15 s, the notice after 60 s of silence. */
function watch(before: string[] = []) {
  const log = (session = "own") => join(dir, `${session}.txt`);
  const write = (row: string, session?: string) => appendFileSync(log(session), `${new Date().toISOString()} ${row}\n`);
  writeFileSync(log(), "");
  for (const row of before) write(row);
  const stops: Error[] = [], notices: string[] = [];
  const acp = { lastInboundAt: Date.now(), touch() {}, failAll: (error: Error) => { stops.push(error); current.state.settled = true; } };
  const current = { state: { settled: false }, asks: new Map(), runningTools: new Set(), stopQuietWatch: null } as unknown as AcpTurn;
  const session = { sessionId: "own", env: {}, acp, child: { pid: 1 }, current } as unknown as AcpSession;
  startAcpQuietWatch({
    support: { displayName: "Qwen", statusLog: { path: (_env, id) => log(id), parse: quietStatus.parseQwenLogLine } },
    session, current, stuckAfterMs: 60_000, notice: (message) => notices.push(message),
  });
  return { write, stops, notices, reply: () => { acp.lastInboundAt = Date.now(); }, pass: (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1_000), stop: () => current.stopQuietWatch?.() };
}

it("keeps a usage limit Qwen logged once, right after the prompt, and ends the turn on it", async () => {
  const w = watch();
  await w.pass(2);
  w.write(LONG);
  await w.pass(88);
  expect(w.notices.join("\n")).toMatch(/rate limit \(HTTP 429\)/);
  expect(w.stops).toEqual([]);
  await w.pass(60);
  expect(w.stops).toEqual([expect.objectContaining({ acpUsageLimit: true })]);
  w.stop();
});

it("forgets that limit once Qwen speaks after it, even before the watch's next look", async () => {
  const w = watch();
  await w.pass(2);
  w.write(LONG);
  await w.pass(5);
  w.reply();
  await w.pass(300);
  expect(w.notices.join("\n")).not.toMatch(/rate limit/);
  expect(w.stops).toEqual([]);
  w.stop();
});

it("keeps a limit logged after Qwen last spoke, though both came between two looks", async () => {
  const w = watch();
  await w.pass(2);
  w.reply();
  await w.pass(3);
  w.write(LONG);
  await w.pass(175);
  expect(w.stops).toEqual([expect.objectContaining({ acpUsageLimit: true })]);
  w.stop();
});

it("takes nothing from an earlier turn's row, another session's log or a short retry", async () => {
  const w = watch([LONG]);
  await w.pass(2);
  w.write(LONG, "other");
  w.write(SHORT);
  await w.pass(300);
  expect(w.notices.join("\n")).toMatch(/waiting on its model/);
  expect(w.notices.join("\n")).not.toMatch(/rate limit/);
  expect(w.stops).toEqual([]);
  w.stop();
});
