// Whether a teammate's consult or notice runs on the receiving bot's light model (ADR 0018). Pure: the caller reads the
// bot, the instance's settings and catalog, the refusal and the hold, and this only decides.
import { offeredEffortLevels, type EffortOfferingInstance } from "../../packages/phone-protocol/src/effort-levels.ts";
import type { EffortLevel, ModelSelection } from "../../shared/wire.ts";

export type ModelTier = "light" | "default";

export interface LightRouteInput {
  mode: "consult" | "notify" | "work";
  /** coordinate_bots' model_tier; absent is light. */
  modelTier?: ModelTier;
  /** coordinate_bots' thread: only "standing" may take the light route. */
  thread: string;
  /** Sent to a room, or from one. */
  room: boolean;
  answers: boolean;
  post: boolean;
  /** start_thread's report_back into the sender's own new thread. */
  ownThread: boolean;
  /** Sent to the sending bot itself. */
  self: boolean;
  recipient: { lightPeerTurns?: boolean; modelSelection: ModelSelection };
  /** The light model of the recipient's instance (`instances.<id>.lightModel`). */
  lightModel: string | undefined;
  /** The recipient's instance as it runs now; undefined when it does not. */
  instance: LightInstance | undefined;
  /** The instance refused its light model. */
  refused: boolean;
  /** A limit of the model's own holds this selection. */
  held: (selection: ModelSelection) => boolean;
}

export interface LightInstance extends EffortOfferingInstance {
  models?: { options?: readonly { id: string; label?: string; effortLevels?: readonly EffortLevel[] }[] };
}

export interface LightRoute {
  selection: ModelSelection;
  /** The light model's name, for the receipt. */
  label: string;
}

/** The light model's selection, or null when the send goes as today. */
export function lightRouteFor(input: LightRouteInput): LightRoute | null {
  if (input.mode === "work" || input.modelTier === "default") return null;
  if (input.room || input.thread !== "standing" || input.answers || input.post || input.ownThread || input.self) return null;
  if (input.recipient.lightPeerTurns !== true || !input.lightModel || input.refused) return null;
  const option = input.instance?.models?.options?.find((candidate) => candidate.id === input.lightModel);
  if (!option) return null;
  const { instanceId, effort } = input.recipient.modelSelection;
  const offered = offeredEffortLevels(input.instance, input.lightModel);
  const selection: ModelSelection = { instanceId, model: input.lightModel, ...(effort && offered.includes(effort) ? { effort } : {}) };
  if (input.held(selection)) return null;
  return { selection, label: option.label || option.id };
}
