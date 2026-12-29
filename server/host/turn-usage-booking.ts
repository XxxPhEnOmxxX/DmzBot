import type { createTurnMeasures } from "../turn-measure.ts";
import { modelContextWindow } from "../model-context-window.ts";
import type { RoutineRun } from "../routines.ts";
import type { BotRecord, Store } from "../store.ts";
import type { UsageRow, UsageTrigger } from "../usage-ledger.ts";

type Tokens = { input?: number; output?: number; cachedInput?: number };
type Selection = BotRecord["modelSelection"];

/** The usage ledger's rows of turns, the only ones marked `turn`: each turn is booked once, whoever ends it. */
export function createTurnUsageBooking(deps: {
  store: Pick<Store, "addTaskUsage" | "bot" | "patchTask" | "taskByThread">;
  book: (row: Omit<UsageRow, "at" | "costSource">, tokensReported: boolean) => void;
  measures: Pick<ReturnType<typeof createTurnMeasures>, "take">;
  routedModel: (threadId: string) => string | undefined;
  /** The bot as the running turn holds it. */
  turnBot: (threadId: string) => BotRecord | undefined;
  driverKind: (instanceId: string) => string | undefined;
  trigger: (threadId: string) => UsageTrigger | undefined;
  routineRun: (threadId: string) => RoutineRun | null;
  roomSelection: (threadId: string) => Selection | undefined;
  roomBooked: (groupId: string) => void;
}) {
  const { store } = deps;
  const tokenFields = (tokens: Tokens | undefined) => ({
    input: tokens?.input ?? 0, output: tokens?.output ?? 0,
    ...(typeof tokens?.cachedInput === "number" ? { cachedInput: tokens.cachedInput } : {}),
  });
  const routineTrigger = (run: RoutineRun): UsageTrigger => ({ kind: "routine", routineId: run.routineId, label: run.routineName, runId: run.id });

  return {
    /** The task tally and ledger row of one direct turn, written once: by its completion, or by the watchdog that cut it. */
    bookDirectTurnUsage({ bot, threadId, turnId, tokens, context, cost, routineRun, internal }: {
      bot: BotRecord; threadId: string; turnId?: string; tokens?: Tokens;
      context?: { tokens?: number; window?: number }; cost: number | null;
      routineRun: RoutineRun | null; internal: boolean;
    }): Selection {
      const routedModel = deps.routedModel(threadId);
      const contextModel = routedModel ?? store.taskByThread(bot.id, threadId)?.modelSelection?.model ?? bot.modelSelection.model;
      store.addTaskUsage(bot.id, threadId, {
        input: tokens?.input,
        output: tokens?.output,
        cachedInput: tokens?.cachedInput,
        costUsd: cost,
        context: { tokens: context?.tokens, window: context?.window ?? modelContextWindow(contextModel) },
      });
      const settledTask = store.taskByThread(bot.id, threadId);
      const selection = settledTask?.modelSelection ?? bot.modelSelection;
      // A provider that omitted a context measurement must not reuse a stale reading from another model or a pre-compaction session.
      const measuredSelection = deps.turnBot(threadId)?.modelSelection ?? selection;
      store.patchTask(bot.id, threadId, { lastContextModel: Number.isFinite(context?.tokens) && (context?.tokens ?? 0) > 0
        ? `${measuredSelection.instanceId}:${routedModel ?? measuredSelection.model}` : undefined });
      deps.book({
        turn: true,
        botId: bot.id,
        botName: bot.name,
        threadId,
        instanceId: selection.instanceId,
        driverKind: deps.driverKind(selection.instanceId) ?? "unknown",
        model: routedModel ?? selection.model,
        ...tokenFields(tokens),
        ...deps.measures.take(threadId, turnId),
        costUsd: cost,
        trigger: routineRun ? routineTrigger(routineRun)
          : internal ? { kind: "bot", ...(settledTask?.openedBy?.botId ? { botId: settledTask.openedBy.botId } : {}) }
          : deps.trigger(threadId) ?? { kind: "owner" },
      }, Boolean(tokens));
      return selection;
    },

    /** The ledger row of one room member's turn, written once: by its completion, or by the watchdog or time limit that cut it. */
    bookRoomTurnUsage({ groupId, speaker, threadId, turnId, tokens, cost }: {
      groupId: string; speaker: { botId: string; name: string }; threadId: string; turnId?: string; tokens?: Tokens; cost: number | null;
    }): Selection | undefined {
      const selection = deps.roomSelection(threadId) ?? store.bot(speaker.botId)?.modelSelection;
      const routineRun = deps.routineRun(threadId);
      deps.book({
        turn: true,
        botId: speaker.botId,
        botName: speaker.name,
        threadId,
        instanceId: selection?.instanceId ?? "unknown",
        driverKind: (selection && deps.driverKind(selection.instanceId)) ?? "unknown",
        model: selection?.model ?? "unknown",
        ...tokenFields(tokens),
        ...deps.measures.take(threadId, turnId),
        costUsd: cost,
        trigger: routineRun ? routineTrigger(routineRun) : deps.trigger(threadId) ?? { kind: "owner" },
      }, Boolean(tokens));
      deps.roomBooked(groupId);
      return selection;
    },
  };
}
