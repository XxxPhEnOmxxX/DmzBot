// When the mark of a trigger's line goes (spec 2026-12-27-99, section 5). Without it the line speaks in its group again.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { layerId, subjectAudience } from "../audience.ts";
import { openMessengers, type MessengerDb } from "../messengers/db.ts";
import { openWorkLines, type WorkLines } from "../work-lines/lines.ts";
import { createLineEnding } from "./line-ending.ts";
import { createGroupExpiry, type GroupExpiryDeps } from "./messenger-group-expiry.ts";
import { createTriggerLines, dropGoneMarks } from "./messenger-trigger-lines.ts";
import { createLineReach } from "./messenger-trigger-speech.ts";

const DAY = 24 * 60 * 60_000, START = 100 * DAY;
let dir: string, lines: WorkLines, channels: MessengerDb, clock: number, line: string, broken: boolean;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-trigger-marks-")); clock = START; broken = false;
  lines = openWorkLines(dir, { now: () => clock }); channels = openMessengers(dir);
  line = lines.startSession({ bot: "orders", origin: "group", source: "messenger-trigger:t1", ref: channels.refOf("trigger-line", "g1") }, "work").id;
  channels.db.prepare("INSERT INTO trigger_lines (line, saw, at) VALUES (?, 'route', ?)").run(line, START);
});
afterEach(() => { lines.close(); channels.close(); rmSync(dir, { recursive: true, force: true }); });

const marks = () => Number(channels.db.prepare("SELECT count(*) AS n FROM trigger_lines").get()!.n);
const clean = () => createLineReach({ store: channels, lineOf: () => null, marks: () => [], connects: () => false, classOf: () => null, ownTools: () => false, commands: () => false }).clean(line);
const drop = () => dropGoneMarks({ db: channels.db, registry: lines, dataDir: dir });
const triggerLines = () => createTriggerLines({ lines: { registry: () => lines, refusal: () => new Error("no lines") }, bots: () => [{ id: "orders" }], refOf: channels.refOf });
const ending = () => createLineEnding({
  endSession: async (_bot, thread) => { lines.endSession(thread, "done"); }, busy: () => false, dropFiles: async () => {},
  deleteTasks: (_bot, threads) => { if (broken) throw new Error("disk"); for (const thread of threads) lines.forgetThread(thread); },
});
const expiry = () => createGroupExpiry({
  dataDir: dir, lines: { registry: () => lines }, now: () => clock, busy: () => false, queues: null, threadLanguage: () => "en", store: { bots: [] } as never,
  forgetSessions: () => true, forgetCopies: () => {}, forgetRuns: () => {}, removeUploads: async () => {},
  triggers: { lines: triggerLines().all, erase: (found) => ending().erase(lines, found, null), forgetLearned: async () => {}, dropMarks: drop },
} satisfies GroupExpiryDeps);
/** As deleting the group does (messenger-host.ts). */
const deleteGroup = async () => { await ending().erase(lines, triggerLines().ofGroup("g1"), "ana"); drop(); };

describe("the mark of a trigger's line", () => {
  it("goes with the group that is deleted", async () => {
    await deleteGroup();
    expect(marks()).toBe(0);
  });

  it("goes with the conversations past the term, and stays a day before", async () => {
    clock += 29 * DAY;
    await expiry().expire().uploads;
    expect([marks(), clean()]).toEqual([1, false]);
    clock += DAY;
    await expiry().expire().uploads;
    expect(marks()).toBe(0);
  });

  it("stays, and the line silent, while a conversation could not go, and the next time takes it", async () => {
    broken = true;
    await expect(deleteGroup()).rejects.toThrow("disk");
    drop();
    clock += 30 * DAY;
    await expiry().expire().uploads;
    expect([marks(), clean()]).toEqual([1, false]);
    broken = false;
    await expiry().expire().uploads;
    expect(marks()).toBe(0);
  });

  it("stays while what the line learned is there", async () => {
    const layer = join(dir, "workspaces", layerId("orders", subjectAudience(line)));
    mkdirSync(layer, { recursive: true });
    await deleteGroup();
    expect([marks(), clean()]).toEqual([1, false]);
    rmSync(layer, { recursive: true });
    drop();
    expect(marks()).toBe(0);
  });
});
