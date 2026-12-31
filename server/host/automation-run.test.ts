import { describe, expect, it } from "vitest";

import { automationRunOf } from "./automation-run.ts";

const RUN = { id: "run-1", routineId: "hook", botId: "bot-1", threadId: "t-1", webhookId: "hook", status: "running" };
const CALLER = { botId: "bot-1", threadId: "t-1", generation: "g-1" };

const runFor = (run: object = {}, { own = RUN.id as string | undefined, stopped = false, caller = {}, generations = ["g-1"], resumed = false } = {}) =>
  automationRunOf({ ...CALLER, ...caller }, {
    request: () => ({ generations: new Set(generations), stopped }),
    runOf: (generation) => (generation === "g-1" && own !== undefined ? { run: own, resumed } : undefined),
    run: (id) => (id === RUN.id ? ({ ...RUN, ...run } as never) : undefined),
  });

describe("the automation run whose own turn is calling", () => {
  it.each<[string, object, string]>([
    ["a webhook's", {}, "hook"],
    ["a connected app's", { routineId: "app-trigger", webhookId: "app-trigger" }, "app-trigger"],
    ["a scheduled routine's", { routineId: "daily", webhookId: undefined }, "daily"],
    ["an entry channel's", { routineId: "ch_1", webhookId: "ch_1", batchRef: "b", subjectRef: "s" }, "ch_1"],
  ])("is %s run, under its automation", (_name, run, channel) => {
    expect(runFor(run)).toEqual({ id: "run-1", channel });
    expect(runFor({ ...run, status: "waiting" })).toEqual({ id: "run-1", channel });
  });

  it.each<[string, Parameters<typeof runFor>]>([
    ["a person's turn, though the run waits there", [{ status: "waiting" }, { own: undefined }]],
    ["a turn a newer one took over", [{}, { generations: ["g-2"] }]],
    ["a stopped turn", [{}, { stopped: true }]],
    ["a run that ended", [{ status: "completed" }]],
    ["a run that failed", [{ status: "failed" }]],
    ["a run that has not started", [{ status: "queued" }]],
    ["another bot's conversation", [{ botId: "bot-2" }]],
    ["another conversation", [{ threadId: "t-2" }]],
    ["another run", [{}, { own: "run-2" }]],
    ["an engine outside DmzBot", [{}, { caller: { externalRuntime: {} } }]],
  ])("is none for %s", (_name, [run, how]) => { expect(runFor(run, how)).toBeNull(); });
});
