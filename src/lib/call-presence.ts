import type { LiveMediaPhase } from "./live-call-media";
import { isLiveCallRunning } from "./live-call-media";

export function callInProgress(onCall: string | null, phase: LiveMediaPhase): boolean {
  return onCall !== null || isLiveCallRunning(phase);
}

export function useReportCallPresence(): void {}
