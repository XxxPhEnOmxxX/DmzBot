import { supportsApprovalMode } from "../shared/approval-mode.ts";
import { recoveryCapabilityError } from "./automatic-recovery.ts";
import type { ModelSelection } from "./contracts.ts";
import { imageRouteChoice, type ImageRouteEngine } from "./image-route.ts";

export interface ImageRouteTurnHost {
  engine(id: string): ImageRouteEngine | undefined;
  changing(id: string): boolean;
}

/** The route a turn uses: throws a 409 refusal, reports a fallback, and otherwise returns the bot's selection. */
export function chooseImageRoute(
  bot: { modelSelection: ModelSelection; imageModelSelection?: ModelSelection },
  task: { modelSelection?: ModelSelection },
  images: number,
  host: ImageRouteTurnHost,
  approvalMode: Parameters<typeof supportsApprovalMode>[1],
): { selection: ModelSelection; fallback: boolean } {
  const choice = imageRouteChoice({
    bot, task, images, engine: host.engine,
    supportsApproval: (selection) => supportsApprovalMode(host.engine(selection.instanceId)?.driverKind, approvalMode),
    compatible: (route, primary) => !recoveryCapabilityError(route, primary),
  });
  if (choice.kind === "refuse") throw Object.assign(new Error(choice.reason), { status: 409, code: "image_route" });
  const selection = choice.kind === "route" ? choice.selection : bot.modelSelection;
  if (selection.instanceId !== bot.modelSelection.instanceId && host.changing(selection.instanceId)) {
    throw Object.assign(new Error("this provider account is being updated — try again shortly"), { status: 409, code: "settling" });
  }
  return { selection, fallback: choice.kind === "fallback" };
}
