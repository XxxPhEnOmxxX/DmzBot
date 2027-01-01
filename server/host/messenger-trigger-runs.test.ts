// Why a trigger's run failed is the engine's words, which may quote its group: they go with the conversation, at the term
// and when the group is deleted (spec 2026-12-27-99, section 5; U3).
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openMessengers, type MessengerDb } from "../messengers/db.ts";
import { RoutineManager } from "../routines.ts";
import { openWorkLines, type WorkLines } from "../work-lines/lines.ts";
import { createDeletedRuns, type DeletedRunsDeps } from "./deleted-runs.ts";
import { createLineEnding } from "./line-ending.ts";
import { createGroupExpiry, type GroupExpiryDeps } from "./messenger-group-expiry.ts";
import { createTriggerLines } from "./messenger-trigger-lines.ts";

const DAY = 24 * 60 * 60_000;
let dir: string, lines: WorkLines, channels: MessengerDb, routines: RoutineManager, clock: number;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "dmz-trigger-runs-")); clock = 100 * DAY; lines = openWorkLines(dir, { now: () => clock }); channels = openMessengers(dir);
  routines = new RoutineManager({ file: join(dir, "routines.json"), botState: () => "ready", createTask: () => null, joinConversation: () => "work", startTurn: async () => {}, batchPrompt: () => "A notice" });
  routines.enqueueWebhook({ webhookId: "t1", webhookName: "Leaks", botId: "orders", runOn: "computer", receivedAt: Date.now(), deliveryId: "mt_1", batchRef: "mt_1" });
  await routines.tick();
  lines.openSession(lines.lineFor({ bot: "orders", origin: "group", source: "messenger-trigger:t1", ref: channels.refOf("trigger-line", "g1") }).id, "work");
  routines.failThread("work", "GROUP-WORDS were refused", { cause: "refused" });
});
afterEach(() => { routines.close(); lines.close(); channels.close(); rmSync(dir, { recursive: true, force: true }); });

const kept = () => { routines.close(); return readFileSync(join(dir, "routines.json"), "utf8"); };
function server() {
  const store = { threadsGoing: (_ids: readonly string[]) => {}, botByThread: () => null, groupByThread: () => null, appendMessage: () => {} };
  createDeletedRuns({
    store, language: () => "en", routines, coordinator: { forgetThreads: () => [], stopWaitedFor: () => [] }, bursts: { forgetThreads: () => {} }, connectionRequests: { forgetThreads: () => {} },
  } as unknown as DeletedRunsDeps);
  const ending = createLineEnding({ endSession: async (_bot, thread) => { lines.endSession(thread, "done"); }, busy: () => false, dropFiles: async () => {}, deleteTasks: (_bot, ids) => store.threadsGoing(ids) });
  const triggerLines = createTriggerLines({ lines: { registry: () => lines, refusal: () => new Error("no lines") }, bots: () => [{ id: "orders" }], refOf: channels.refOf });
  return { ending, triggerLines };
}

describe("why a trigger's run failed", () => {
  it("is there a day before the term, and in no byte of the record past it", async () => {
    const { ending, triggerLines } = server();
    const expiry = createGroupExpiry({
      dataDir: dir, lines: { registry: () => lines }, now: () => clock, busy: () => false, queues: null, threadLanguage: () => "en", store: { bots: [] } as never,
      forgetSessions: () => true, forgetCopies: () => {}, forgetRuns: () => {}, removeUploads: async () => {},
      triggers: { lines: triggerLines.all, erase: (found) => ending.erase(lines, found, null), forgetLearned: async () => {}, dropMarks: () => {} },
    } satisfies GroupExpiryDeps);
    clock += 29 * DAY;
    await expiry.expire().uploads;
    expect(routines.listRuns()[0]!.error).toContain("GROUP-WORDS");
    clock += DAY;
    await expiry.expire().uploads;
    expect(routines.listRuns()[0]).toMatchObject({ status: "failed" });
    expect(kept()).not.toContain("GROUP-WORDS");
  });

  it("goes with the group that is deleted", async () => {
    const { ending, triggerLines } = server();
    await ending.erase(lines, triggerLines.ofGroup("g1"), "ana");
    expect(kept()).not.toContain("GROUP-WORDS");
  });
});
