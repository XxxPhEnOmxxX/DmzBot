import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { Store, type TaskRecord } from "../store.ts";
import { closeConsultThreads, consultThreadFor } from "./consult-thread.ts";

const own = (): ModelSelection => ({ instanceId: "claude", model: "claude-sonnet-5" });
const haiku: ModelSelection = { instanceId: "claude", model: "claude-haiku-5-5" };

function fixture() {
  const store = new Store(own);
  const counter = store.createBot({ name: "Contador" });
  const writer = store.createBot({ name: "Redatora" });
  const audience = new Map<string, string>([["writer-ana", "ana"], ["writer-bia", "bia"]]);
  const open = (fromThreadId: string, selection = haiku) => store.createTask(counter.id, "@Redatora · consult", false, undefined,
    { botId: writer.id, name: writer.name, threadId: fromThreadId, kind: "consult", at: 1 }, undefined, selection)!;
  const find = (fromThreadId: string, selection = haiku) => consultThreadFor(store, {
    recipientId: counter.id, senderId: writer.id, selection, now: 99,
    sameAudience: (task: TaskRecord) => audience.get(task.openedBy?.threadId ?? "") === audience.get(fromThreadId),
  });
  return { store, counter, writer, open, find };
}

describe("a teammate's consult conversation", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  it("is reused for the same sender, audience and light model, and kept apart for another audience", () => {
    const { open, find } = fixture();
    expect(find("writer-ana")).toBeUndefined();
    const ana = open("writer-ana");
    expect(find("writer-ana")?.threadId).toBe(ana.threadId);
    expect(find("writer-bia")).toBeUndefined();
  });

  it("is never the work conversation, nor a closed or archived consult", () => {
    const { store, counter, writer, open, find } = fixture();
    store.createTask(counter.id, "@Redatora · work", false, undefined, { botId: writer.id, name: writer.name, threadId: "writer-ana", kind: "work", at: 1 }, undefined, haiku);
    expect(find("writer-ana")).toBeUndefined();
    const archived = open("writer-ana");
    store.patchTask(counter.id, archived.threadId, { archivedAt: 5 });
    expect(find("writer-ana")).toBeUndefined();
  });

  it("closes the live one on another model, so the next consult opens a new one, and never changes its model", () => {
    const { store, counter, writer, open, find } = fixture();
    const old = open("writer-ana");
    expect(find("writer-ana", { ...haiku, model: "claude-haiku-6" })).toBeUndefined();
    const closed = store.taskByThread(counter.id, old.threadId)!;
    expect(closed.closedBy).toEqual({ botId: writer.id, name: writer.name, at: 99 });
    expect(closed.modelSelection).toEqual(haiku);
    expect(find("writer-ana")).toBeUndefined();
  });

  it("closes every live consult conversation of a bot at once", () => {
    const { store, counter, open } = fixture();
    const ana = open("writer-ana"), bia = open("writer-bia");
    closeConsultThreads(store, counter.id, 7);
    expect(store.taskByThread(counter.id, ana.threadId)?.closedBy?.at).toBe(7);
    expect(store.taskByThread(counter.id, bia.threadId)?.closedBy?.at).toBe(7);
  });
});
