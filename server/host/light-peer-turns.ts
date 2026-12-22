// The light route of coordinate_bots (ADR 0018): whether a teammate's consult or notice runs on the recipient's light
// model, and in which consult conversation; and what happens when that model does not take the turn. server/index.ts asks
// it before it picks the work thread, and gives its fallback to the turn's quick-model fallback.
import type { CoordinateBotsCall } from "../coordinator.ts";
import type { ModelSelection } from "../../shared/wire.ts";
import type { QuickRoute } from "../quick-model-fallback.ts";
import { serverLine } from "../server-lines.ts";
import type { Store, TaskRecord } from "../store.ts";
import { closeConsultThread, consultThreadFor } from "./consult-thread.ts";
import { lightModelRefusals, type LightModelRefusals } from "./light-model-refusals.ts";
import { lightRouteFor, type LightInstance, type LightRoute } from "./light-route.ts";

export interface LightPeerTurnsDeps {
  store: () => Pick<Store, "tasks" | "setTaskClosedBy" | "bot" | "taskByThread" | "appendMessage">;
  /** `instances.<id>.lightModel`. */
  lightModel: (instanceId: string) => string | undefined;
  /** The instance as it runs now. */
  instance: (instanceId: string) => LightInstance | undefined;
  /** A limit of the model's own holds it. */
  held: (selection: ModelSelection) => boolean;
  /** Holds it until its own limit resets. */
  hold: (selection: ModelSelection, resetsAt?: number) => void;
  /** Ignores what a turn the engine never started still sends. */
  retire: (turnId: string) => void;
  language: (threadId: string) => string | undefined;
  refusals?: Pick<LightModelRefusals, "refused" | "remember">;
  now?: () => number;
}

export interface LightPeerRoute extends LightRoute {
  /** The live consult conversation to continue; undefined to open one on `selection`. */
  task: TaskRecord | undefined;
}

export function createLightPeerTurns(deps: LightPeerTurnsDeps) {
  const refusals = deps.refusals ?? lightModelRefusals();
  const label = (instanceId: string, model: string) => deps.instance(instanceId)?.models?.options?.find((option) => option.id === model)?.label ?? model;
  return {
    route(input: { call: Pick<CoordinateBotsCall, "modelTier" | "thread" | "answers" | "post" | "ownThread">; mode: "consult" | "notify" | "work";
      room: boolean; recipient: { id: string; lightPeerTurns?: boolean; modelSelection: ModelSelection }; senderId: string;
      sameAudience: (task: TaskRecord) => boolean }): LightPeerRoute | null {
      const { call, recipient } = input;
      const instanceId = recipient.modelSelection.instanceId;
      const route = lightRouteFor({
        mode: input.mode, modelTier: call.modelTier, thread: call.thread, room: input.room, answers: Boolean(call.answers), post: Boolean(call.post),
        ownThread: Boolean(call.ownThread), self: recipient.id === input.senderId, recipient, lightModel: deps.lightModel(instanceId),
        instance: deps.instance(instanceId), refused: refusals.refused(instanceId), held: deps.held,
      });
      if (!route) return null;
      const task = consultThreadFor(deps.store(), { recipientId: recipient.id, senderId: input.senderId, selection: route.selection,
        sameAudience: input.sameAudience, now: (deps.now ?? Date.now)() });
      return { ...route, task };
    },

    /** How a turn in a consult conversation runs again on the bot's own model when its light one is refused or at its own
     * limit; undefined for any other turn. The conversation keeps its model and closes, so the next consult goes as today
     * while that lasts and opens a new one after. */
    fallback(botId: string, threadId: string, running: { instanceId: string; model: string }): QuickRoute | undefined {
      const store = deps.store(), task = store.taskByThread(botId, threadId), own = store.bot(botId)?.modelSelection;
      const { instanceId, model } = running;
      if (task?.openedBy?.kind !== "consult" || task.modelSelection?.model !== model) return undefined;
      if (!own || own.instanceId !== instanceId || own.model === model) return undefined;
      return { model, own, reason: "light", onFallback: (cause) => {
        if (cause.kind === "limit") {
          deps.hold({ instanceId, model }, cause.resetsAt);
          if (cause.turnId) deps.retire(cause.turnId);
        } else if (deps.lightModel(instanceId) === model) refusals.remember(instanceId, model);
        closeConsultThread(store, botId, task, (deps.now ?? Date.now)());
        store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { ok: true,
          name: `notice: ${serverLine(deps.language(threadId), "server.lightModel.fellBack", { light: label(instanceId, model), own: label(instanceId, own.model) })}` } });
      } };
    },
  };
}
