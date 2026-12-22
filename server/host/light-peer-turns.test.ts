import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { Store } from "../store.ts";
import { createLightPeerTurns } from "./light-peer-turns.ts";

const haiku: ModelSelection = { instanceId: "claude", model: "claude-haiku-5-5" };

function fixture(lightModel = haiku.model) {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5-5", effort: "medium" }));
  const counter = store.createBot({ name: "Contador" });
  const writer = store.createBot({ name: "Redatora" });
  const by = { botId: writer.id, name: writer.name, threadId: "writer-ana", at: 1 };
  const consult = store.createTask(counter.id, "@Redatora · consult", false, undefined, { ...by, kind: "consult" }, undefined, haiku)!;
  const work = store.createTask(counter.id, "@Redatora · work", false, undefined, { ...by, kind: "work" })!;
  const refusals = { refused: vi.fn(() => false), remember: vi.fn() };
  const hold = vi.fn(), retire = vi.fn();
  const light = createLightPeerTurns({
    store: () => store, lightModel: () => lightModel, held: () => false, refusals, hold, retire, language: () => "en", now: () => 99,
    instance: () => ({ models: { options: [{ id: "claude-sonnet-5-5", label: "Sonnet 5.5" }, { id: haiku.model, label: "Haiku 5.5" }] } }),
  });
  return { store, counter, writer, consult, work, light, refusals, hold, retire };
}

describe("a consult turn's way back to the bot's own model", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  it("is there only for a consult conversation's turn on its light model, on the bot's own engine", () => {
    const { store, counter, consult, work, light } = fixture();
    expect(light.fallback(counter.id, consult.threadId, haiku)).toMatchObject({ model: haiku.model, reason: "light", own: { model: "claude-sonnet-5-5", effort: "medium" } });
    expect(light.fallback(counter.id, work.threadId, haiku)).toBeUndefined();
    expect(light.fallback(counter.id, consult.threadId, { ...haiku, model: "claude-sonnet-5-5" })).toBeUndefined();
    store.patchBot(counter.id, { modelSelection: { instanceId: "codex", model: "gpt-5.5" } });
    expect(light.fallback(counter.id, consult.threadId, haiku)).toBeUndefined();
  });

  it("keeps a refusal, closes the conversation on its model and says so there", () => {
    const { store, counter, writer, consult, light, refusals, hold } = fixture();
    light.fallback(counter.id, consult.threadId, haiku)!.onFallback({ kind: "refused" });
    expect(refusals.remember).toHaveBeenCalledExactlyOnceWith("claude", haiku.model);
    expect(hold).not.toHaveBeenCalled();
    const task = store.taskByThread(counter.id, consult.threadId)!;
    expect(task.closedBy).toEqual({ botId: writer.id, name: writer.name, at: 99 });
    expect(task.modelSelection).toEqual(haiku);
    const row = store.messagesFor(consult.threadId).at(-1)!;
    expect(row).toMatchObject({ role: "bot", kind: "activity", tool: { ok: true } });
    expect(row.tool!.name).toContain("Haiku 5.5");
    expect(row.tool!.name).toContain("Sonnet 5.5");
  });

  it("holds the light model until its limit resets, with no refusal kept, and retires the turn that never started", () => {
    const { store, counter, consult, light, refusals, hold, retire } = fixture();
    light.fallback(counter.id, consult.threadId, haiku)!.onFallback({ kind: "limit", resetsAt: 500, turnId: "t-1" });
    expect(hold).toHaveBeenCalledExactlyOnceWith(haiku, 500);
    expect(retire).toHaveBeenCalledExactlyOnceWith("t-1");
    expect(refusals.remember).not.toHaveBeenCalled();
    expect(store.taskByThread(counter.id, consult.threadId)?.closedBy).toBeTruthy();
  });

  it("does not hold an older light model's refusal against the one chosen since", () => {
    const { counter, consult, light, refusals } = fixture("claude-haiku-6");
    light.fallback(counter.id, consult.threadId, haiku)!.onFallback({ kind: "refused" });
    expect(refusals.remember).not.toHaveBeenCalled();
  });
});
