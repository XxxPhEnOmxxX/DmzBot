// Adapted from packages/client-runtime/src/connection/diagnosis.ts at commit abc0fde5, MIT License, Copyright (c) 2026
// T3 Tools Inc. (full text in third_party/t3-code/LICENSE); modified: the steps are those of a saved computer's or server's
// check, every line is localised, and the copied text carries only fixed words and codes.
import { t } from "./i18n";

/** A step of a saved computer's or server's connection check (place-reach.ts). */
export type RemoteAccessStepId = "network" | "reach" | "app" | "signin" | "version";
export type RemoteAccessStepResult = "ok" | "failed" | "unchecked";

export interface RemoteAccessStep {
  id: RemoteAccessStepId;
  label: string;
  result: RemoteAccessStepResult;
  reason: string;
}

export interface RemoteAccessDiagnosis {
  /** The first failed step's reason, or how it stands when nothing failed. */
  headline: string;
  steps: RemoteAccessStep[];
  /** What the person can do, for the first failed step. */
  next: string[];
  /** For the copied text only: fixed keys, and values that are codes, counts, yes/no or a version. */
  facts: Array<[string, string]>;
  failed: boolean;
}

const MARK = { ok: "remote.diagnosis.mark.ok", failed: "remote.diagnosis.mark.failed", unchecked: "remote.diagnosis.mark.unchecked" } as const;

export const remoteAccessStepMark = (result: RemoteAccessStepResult): string => t(MARK[result]);

/** One plain-text block to paste into a support message. It holds the localised lines above and the facts, nothing
 * else: no email, address, token, pairing code or key. */
export function remoteAccessDiagnosisText(diagnosis: RemoteAccessDiagnosis): string {
  return [
    t("remote.diagnosis.copyTitle", { headline: diagnosis.headline }),
    "",
    ...diagnosis.steps.map((step) => `${step.label}: ${remoteAccessStepMark(step.result)} · ${step.reason}`),
    ...(diagnosis.next.length ? ["", ...diagnosis.next.map((line) => `- ${line}`)] : []),
    "",
    ...diagnosis.facts.map(([key, value]) => `${key}: ${value}`),
  ].join("\n");
}
