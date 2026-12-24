// What the Automations screen will show of unattended work (ADR 0021, "Evento de acompanhamento"): kept on disk,
// without content, the same kind of event of one run being one line with a count.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { createAutomationLog, type WorkEvent } from "./automation-log.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-automation-log-"));
afterAll(async () => { await removeTempDir(folder); });
let files = 0;
const file = () => join(folder, `log-${++files}.json`);

const refused = (over: Partial<WorkEvent> = {}): WorkEvent => ({
  at: 1, type: "mandate-refused", subject: { kind: "routine", id: "r1" }, responsible: "p_a", runId: "run1", threadId: "t1",
  tool: "POST pages/publish", reason: "responsible-lacks", needsAttention: true, ...over,
});

describe("the log of unattended work", () => {
  it("joins the same event of one run into one line with a count, and keeps apart what differs", () => {
    const log = createAutomationLog({ file: file() });
    log.record(refused());
    log.record(refused({ at: 5 }));
    log.record(refused({ tool: "POST bots" }));
    log.record(refused({ runId: "run2" }));
    expect(log.events().map((line) => [line.runId, line.tool, line.count, line.at])).toEqual([
      ["run1", "POST pages/publish", 2, 5], ["run1", "POST bots", 1, 1], ["run2", "POST pages/publish", 1, 1],
    ]);
  });

  it("never joins events that belong to no run", () => {
    const log = createAutomationLog({ file: file() });
    log.record(refused({ runId: undefined }));
    log.record(refused({ runId: undefined }));
    expect(log.events()).toHaveLength(2);
  });

  it("is still there after a restart, with who was already told", () => {
    const path = file();
    const first = createAutomationLog({ file: path });
    first.record(refused());
    expect(first.claimNotice("run1")).toBe(true);
    expect(first.claimNotice("run1")).toBe(false);
    const again = createAutomationLog({ file: path });
    expect(again.events()).toMatchObject([{ runId: "run1", count: 1 }]);
    expect(again.claimNotice("run1")).toBe(false);
    expect(again.claimNotice("run2")).toBe(true);
  });

  it("starts empty from a missing or damaged file, and keeps only the newest lines", () => {
    const path = file();
    writeFileSync(path, "not json");
    const log = createAutomationLog({ file: path, max: 2 });
    expect(log.events()).toEqual([]);
    for (const runId of ["a", "b", "c"]) log.record(refused({ runId }));
    expect(log.events().map((line) => line.runId)).toEqual(["b", "c"]);
    expect(JSON.parse(readFileSync(path, "utf8")).events).toHaveLength(2);
  });

  it("writes only the fields of the contract", () => {
    const path = file();
    createAutomationLog({ file: path }).record({ ...refused(), body: "secret words", url: "https://x.test/a?token=1" } as WorkEvent);
    const saved = readFileSync(path, "utf8");
    expect(saved).not.toContain("secret words");
    expect(saved).not.toContain("token=1");
  });
});

describe("a mandate event", () => {
  it("joins by class, so two classes of one tool stay apart", () => {
    const log = createAutomationLog({ file: file() });
    const event = { at: 1, type: "mandate-refused" as const, subject: { kind: "routine" as const, id: "r" }, runId: "run", tool: "t", needsAttention: true };
    log.record({ ...event, cls: "write" });
    log.record({ ...event, cls: "write" });
    log.record({ ...event, cls: "native" });
    expect(log.events()).toMatchObject([{ cls: "write", count: 2 }, { cls: "native", count: 1 }]);
  });
});
