import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TurnUsageLimitRefusedError, type ModelCatalog, type ProviderInstance, type RuntimeEvent, type RuntimeEventListener, type SendTurnInput } from "./contracts.ts";
import { EventBus } from "./harness/bus.ts";
import { QuickModelFallback, refusesModel, type QuickRoute } from "./quick-model-fallback.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { routeDirectTurn } from "./turn-route.ts";

const CHATGPT_REFUSAL = 'unexpected status 400 Bad Request: {"type":"invalid_request_error","message":"The \'gpt-5.4-mini\' model is not supported when using Codex with a ChatGPT account."}';

type Emit = (type: string, extra?: Record<string, unknown>) => void;
type Play = ((emit: Emit) => void) | Error;

/** An engine whose nth sendTurn plays the nth script, after sendTurn has answered, as real adapters do. */
function engine(scripts: Play[]) {
  const listeners = new Set<RuntimeEventListener>();
  const sent: SendTurnInput[] = [];
  const interrupted: string[] = [];
  const adapter = {
    provider: "codex",
    onEvent: (listener: RuntimeEventListener) => { listeners.add(listener); return () => listeners.delete(listener); },
    sendTurn: async (input: SendTurnInput) => {
      sent.push(input);
      const turnId = `turn-${sent.length}`;
      const play = scripts[sent.length - 1];
      if (play instanceof Error) throw play;
      const emit: Emit = (type, extra = {}) => {
        for (const listener of listeners) {
          listener({ eventId: `${turnId}-${type}`, provider: "codex", threadId: input.threadId, turnId, createdAt: "2026-10-23T00:00:00Z", type, ...extra } as RuntimeEvent);
        }
      };
      setImmediate(() => play?.(emit));
      return { turnId };
    },
    interruptTurn: async (threadId: string) => { interrupted.push(threadId); },
  };
  const instance = { instanceId: "codex", driverKind: "codex", adapter } as unknown as ProviderInstance;
  return { instance, sent, interrupted };
}

const refusedQuickTurn: Play = (emit) => {
  emit("turn.started");
  emit("session.started", { sessionId: "native-1", model: "gpt-5.4-mini" });
  emit("runtime.error", { message: CHATGPT_REFUSAL });
  emit("turn.completed", { ok: false, stopReason: CHATGPT_REFUSAL, cost: null });
};
const answered: Play = (emit) => {
  emit("turn.started");
  emit("item.completed", { itemType: "assistant_text", text: "Hi! All good here." });
  emit("turn.completed", { ok: true, cost: null });
};

describe("refusesModel", () => {
  it("knows a refusal that names the model", () => {
    expect(refusesModel(CHATGPT_REFUSAL, "gpt-5.4-mini")).toBe(true);
    expect(refusesModel("There's an issue with the selected model (claude-haiku-4-5). It may not exist or you may not have access to it.", "claude-haiku-4-5")).toBe(true);
    expect(refusesModel("model_not_found: haiku-9 does not exist", "anthropic/haiku-9")).toBe(true);
  });

  it("leaves other failures, and refusals of another model, alone", () => {
    expect(refusesModel("stream disconnected before completion", "gpt-5.4-mini")).toBe(false);
    expect(refusesModel("400 Bad Request: input is too long", "gpt-5.4-mini")).toBe(false);
    expect(refusesModel(CHATGPT_REFUSAL, "gpt-6-luna")).toBe(false);
    expect(refusesModel(undefined, "gpt-5.4-mini")).toBe(false);
  });
});

describe("QuickModelFallback", () => {
  let scratch: string;
  let file: string;
  let stopped: boolean;
  let fallback: QuickModelFallback;
  let bus: EventBus;
  let delivered: Array<{ event: RuntimeEvent; routed: string | undefined }>;

  beforeEach(() => {
    scratch = mkdtempSync(join(tmpdir(), "dmz-quick-fallback-"));
    file = join(scratch, "refused-quick-models.json");
    stopped = false;
    fallback = new QuickModelFallback({ file, publish: (event) => bus.publish(event), stopped: () => stopped });
    bus = new EventBus(() => {}, (event) => fallback.take(event));
    delivered = [];
    bus.subscribe((event) => delivered.push({ event, routed: fallback.routedModel(event.threadId) }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    bus.detachAll();
    await removeTempDir(scratch);
  });

  const quick = (onFallback = vi.fn()): QuickRoute & { onFallback: ReturnType<typeof vi.fn> } =>
    ({ model: "gpt-5.4-mini", own: { model: "gpt-6-luna", effort: "high", variant: "v" }, onFallback });
  const input: SendTurnInput = { threadId: "t", text: "hey, how are you?", model: "gpt-5.4-mini", system: "You are Elo." };
  const settled = () => vi.waitFor(() => expect(delivered.some(({ event }) => event.type === "turn.completed")).toBe(true));

  it("runs a refused quick turn again on the bot's own model, as one turn with one reply", async () => {
    const { instance, sent } = engine([refusedQuickTurn, answered]);
    bus.attach([instance]);
    const route = quick();

    await expect(fallback.sendTurn(instance, input, route)).resolves.toEqual({ turnId: "turn-1" });
    await settled();

    expect(delivered.map(({ event }) => [event.type, event.turnId])).toEqual([
      ["turn.started", "turn-1"],
      ["session.started", "turn-1"],
      ["item.completed", "turn-1"],
      ["turn.completed", "turn-1"],
    ]);
    expect(delivered.at(-1)).toMatchObject({ event: { ok: true }, routed: undefined });
    expect(delivered.some(({ event }) => event.type === "runtime.error")).toBe(false);
    expect(sent.map(({ model, effort, variant }) => ({ model, effort, variant }))).toEqual([
      { model: "gpt-5.4-mini", effort: undefined, variant: undefined },
      { model: "gpt-6-luna", effort: "high", variant: "v" },
    ]);
    expect(sent[1]).toMatchObject({ threadId: "t", text: input.text, system: input.system });
    expect(route.onFallback).toHaveBeenCalledTimes(1);
  });

  it("remembers the refused quick model for that engine instance, across restarts", async () => {
    const { instance } = engine([refusedQuickTurn, answered]);
    bus.attach([instance]);
    await fallback.sendTurn(instance, input, quick());
    await settled();

    expect([...fallback.refused("codex")]).toEqual(["gpt-5.4-mini"]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ codex: ["gpt-5.4-mini"] });
    const restarted = new QuickModelFallback({ file, publish: () => {}, stopped: () => false });
    expect([...restarted.refused("codex")]).toEqual(["gpt-5.4-mini"]);
    expect([...restarted.refused("claude")]).toEqual([]);

    const catalog: ModelCatalog = { default: "gpt-5.4", options: [{ id: "gpt-5.4", label: "GPT-5.4" }, { id: "gpt-5.4-mini", label: "GPT-5.4 Mini" }] };
    const bot = { replyStyle: "conversational" as const, modelSelection: { instanceId: "codex", model: "gpt-5.4" } };
    const codex = { models: catalog, adapter: { capabilities: { effortLevels: ["low", "high"] as const } } };
    const hi = { text: "hey, how are you?", images: [] };
    expect(routeDirectTurn(bot, {}, [], hi, codex, false, fallback.refused("other")).quickModel).toBe("GPT-5.4 Mini");
    expect(routeDirectTurn(bot, {}, [], hi, codex, false, restarted.refused("codex")).quickModel).toBeUndefined();
  });

  it("keeps a quick turn that worked, and says which model it ran on as it settles", async () => {
    const { instance, sent } = engine([answered]);
    bus.attach([instance]);
    await fallback.sendTurn(instance, input, quick());
    await settled();

    expect(sent).toHaveLength(1);
    expect(delivered.at(-1)).toMatchObject({ event: { type: "turn.completed", ok: true }, routed: "gpt-5.4-mini" });
    expect(fallback.routedModel("t")).toBeUndefined();
  });

  it("passes any other failure through and runs nothing again", async () => {
    const { instance, sent } = engine([(emit) => {
      emit("turn.started");
      emit("runtime.error", { message: "stream disconnected before completion" });
      emit("turn.completed", { ok: false, stopReason: "stream disconnected before completion", cost: null });
    }]);
    bus.attach([instance]);
    const route = quick();
    await fallback.sendTurn(instance, input, route);
    await settled();

    expect(delivered.map(({ event }) => event.type)).toEqual(["turn.started", "runtime.error", "turn.completed"]);
    expect(sent).toHaveLength(1);
    expect(route.onFallback).not.toHaveBeenCalled();
    expect([...fallback.refused("codex")]).toEqual([]);
  });

  it("reports the refusal instead of running again once the person pressed Stop", async () => {
    const { instance, sent } = engine([refusedQuickTurn, answered]);
    bus.attach([instance]);
    stopped = true;
    await fallback.sendTurn(instance, input, quick());
    await settled();

    expect(delivered.map(({ event }) => event.type)).toEqual(["turn.started", "session.started", "runtime.error", "turn.completed"]);
    expect(delivered.at(-1)).toMatchObject({ event: { ok: false }, routed: "gpt-5.4-mini" });
    expect(sent).toHaveLength(1);
  });

  it("reports the refusal when the run on the bot's own model cannot start", async () => {
    const { instance, sent } = engine([refusedQuickTurn]);
    const send = instance.adapter.sendTurn;
    instance.adapter.sendTurn = async (turn) => {
      if (sent.length) throw new Error("engine busy");
      return send(turn);
    };
    bus.attach([instance]);
    await fallback.sendTurn(instance, input, quick());
    await settled();

    expect(delivered.map(({ event }) => event.type)).toEqual(["turn.started", "session.started", "runtime.error", "turn.completed"]);
    expect(delivered.at(-1)?.event).toMatchObject({ turnId: "turn-1", ok: false });
  });

  it("leaves a turn that was not moved to a quick model untouched", async () => {
    const { instance, sent } = engine([refusedQuickTurn]);
    bus.attach([instance]);
    await fallback.sendTurn(instance, { ...input, model: "gpt-6-luna" });
    await settled();

    expect(delivered.map(({ event }) => event.type)).toEqual(["turn.started", "session.started", "runtime.error", "turn.completed"]);
    expect(sent).toHaveLength(1);
  });

  describe("a light model's turn (ADR 0018)", () => {
    const light = (onFallback = vi.fn()) => ({ ...quick(onFallback), reason: "light" as const });
    const limited = (limit: "model" | "engine" | "credits", before: Play = () => {}): Play => (emit) => {
      emit("turn.started");
      if (typeof before === "function") before(emit);
      emit("runtime.error", { message: "You've hit your limit", limit, limitResetsAt: 1_800_000_000_000 });
      emit("turn.completed", { ok: false, stopReason: "quota", cost: null });
    };
    const kinds = () => delivered.map(({ event }) => event.type);

    it("runs a refused turn again on the bot's own model, says why, and leaves the quick models alone", async () => {
      const { instance, sent } = engine([refusedQuickTurn, answered]);
      bus.attach([instance]);
      const route = light();
      await fallback.sendTurn(instance, input, route);
      await settled();
      expect(sent.map(({ model }) => model)).toEqual(["gpt-5.4-mini", "gpt-6-luna"]);
      expect(route.onFallback).toHaveBeenCalledExactlyOnceWith({ kind: "refused" });
      expect([...fallback.refused("codex")]).toEqual([]);
      // What the turn cost, and what held or worked, is the own model's.
      expect(delivered.at(-1)).toMatchObject({ event: { type: "turn.completed", ok: true, turnId: "turn-1" }, routed: "gpt-6-luna" });
      expect(fallback.routedModel("t")).toBeUndefined();
    });

    it("runs a turn its model's own limit stopped again, with the reset, and never shows the error", async () => {
      const { instance, sent } = engine([limited("model"), answered]);
      bus.attach([instance]);
      const route = light();
      await fallback.sendTurn(instance, input, route);
      await settled();
      expect(sent.map(({ model }) => model)).toEqual(["gpt-5.4-mini", "gpt-6-luna"]);
      expect(route.onFallback).toHaveBeenCalledExactlyOnceWith({ kind: "limit", resetsAt: 1_800_000_000_000 });
      expect(kinds()).toEqual(["turn.started", "item.completed", "turn.completed"]);
    });

    it("does the same when the engine rejects the turn for that limit before it starts", async () => {
      const { instance, sent } = engine([new TurnUsageLimitRefusedError("turn-1", "limit", 1_800_000_000_000, "model"), answered]);
      bus.attach([instance]);
      const route = light();
      await expect(fallback.sendTurn(instance, input, route)).resolves.toEqual({ turnId: "turn-2" });
      await settled();
      expect(sent[1]).toMatchObject({ model: "gpt-6-luna", effort: "high", variant: "v" });
      expect(route.onFallback).toHaveBeenCalledExactlyOnceWith({ kind: "limit", resetsAt: 1_800_000_000_000, turnId: "turn-1" });
      expect(delivered.at(-1)).toMatchObject({ event: { turnId: "turn-2", ok: true }, routed: "gpt-6-luna" });
      expect(fallback.routedModel("t")).toBeUndefined();
    });

    it("never switches models for the account's limit or its credits, sent or rejected", async () => {
      for (const scope of ["engine", "credits"] as const) {
        const { instance, sent } = engine([limited(scope), answered]);
        bus.attach([instance]);
        delivered = [];
        const route = light();
        await fallback.sendTurn(instance, input, route);
        await settled();
        expect(sent).toHaveLength(1);
        expect(kinds()).toEqual(["turn.started", "runtime.error", "turn.completed"]);
        bus.detachAll();
        const rejecting = engine([new TurnUsageLimitRefusedError("turn-1", "limit", undefined, scope), answered]);
        await expect(fallback.sendTurn(rejecting.instance, input, route)).rejects.toThrow("limit");
        expect(rejecting.sent).toHaveLength(1);
        expect(route.onFallback).not.toHaveBeenCalled();
      }
    });

    it("does not repeat a turn that already answered or acted when the limit came", async () => {
      const { instance, sent } = engine([limited("model", (emit) => emit("item.completed", { itemType: "assistant_text", text: "Half" })), answered]);
      bus.attach([instance]);
      const route = light();
      await fallback.sendTurn(instance, input, route);
      await settled();
      expect(sent).toHaveLength(1);
      expect(kinds()).toEqual(["turn.started", "item.completed", "runtime.error", "turn.completed"]);
      expect(delivered[2]).toMatchObject({ event: { limit: "model" } });
      expect(route.onFallback).not.toHaveBeenCalled();
    });

    it("falls back once: a failure on the bot's own model ends the turn", async () => {
      const { instance, sent } = engine([limited("model"), limited("model"), answered]);
      bus.attach([instance]);
      const route = light();
      await fallback.sendTurn(instance, input, route);
      await settled();
      expect(sent).toHaveLength(2);
      expect(delivered.at(-1)).toMatchObject({ event: { type: "turn.completed", ok: false, turnId: "turn-1" } });
      expect(route.onFallback).toHaveBeenCalledTimes(1);
    });

    it("does not run again once the person stopped it", async () => {
      const { instance, sent } = engine([new TurnUsageLimitRefusedError("turn-1", "limit", undefined, "model"), answered]);
      stopped = true;
      const route = light();
      await expect(fallback.sendTurn(instance, input, route)).rejects.toThrow("limit");
      expect(sent).toHaveLength(1);
      expect(route.onFallback).not.toHaveBeenCalled();
    });
  });

  it("leaves a quick turn stopped by a limit as it is", async () => {
    const { instance, sent } = engine([(emit) => { emit("turn.started"); emit("runtime.error", { message: "limit", limit: "model" }); emit("turn.completed", { ok: false, stopReason: "quota", cost: null }); }, answered]);
    bus.attach([instance]);
    await fallback.sendTurn(instance, input, quick());
    await settled();
    expect(sent).toHaveLength(1);
  });
});
