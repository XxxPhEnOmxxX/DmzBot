// Adapted from packages/client-runtime/src/connection/diagnosis.ts at commit abc0fde5, MIT License, Copyright (c) 2026
// T3 Tools Inc. (full text in third_party/t3-code/LICENSE); modified: the steps are this computer's own (phone link,
// the phone's way in) read from the state the desktop already holds, every line is localised, and the
// copied text carries only fixed words and codes.
import { companionPairingRoute, type CompanionPairingRouteSource } from "./companion-pairing";
import type { CompanionState } from "./companion-types";
import { t } from "./i18n";

/** A phone's way in (computer, route), or a saved computer's or server's (place-reach.ts). */
export type RemoteAccessStepId = "computer" | "route" | "network" | "reach" | "app" | "signin" | "version";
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

export interface RemoteAccessFacts {
  companion: (CompanionPairingRouteSource & Pick<CompanionState, "enabled" | "error" | "routes" | "e2e" | "devices">) | null;
  setupTimedOut?: boolean;
  appVersion?: string | null;
}

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}(?:-[0-9A-Za-z.]{1,32})?$/;
const hasWifiAddress = (companion: NonNullable<RemoteAccessFacts["companion"]>) => companionPairingRoute(companion, "local") !== null;

interface Evaluated {
  result: RemoteAccessStepResult;
  reason: string;
  next?: string[];
}

function computerStep(companion: RemoteAccessFacts["companion"]): Evaluated {
  if (!companion) return { result: "unchecked", reason: t("remote.diagnosis.notChecked") };
  if (companion.error) return { result: "failed", reason: t("remote.diagnosis.computer.failed"), next: [t("remote.diagnosis.next.restart")] };
  if (!companion.enabled) return { result: "failed", reason: t("remote.diagnosis.computer.off"), next: [t("remote.diagnosis.next.turnOn")] };
  return { result: "ok", reason: t("remote.diagnosis.computer.on") };
}

function routeStep(facts: RemoteAccessFacts): Evaluated {
  const companion = facts.companion;
  if (!companion?.enabled || companion.error) return { result: "unchecked", reason: t("remote.diagnosis.notChecked") };
  const on = (route: "wifi" | "tailscale") => companion.routes?.[route]?.on === true;
  if (on("wifi") && hasWifiAddress(companion)) return { result: "ok", reason: t("remote.diagnosis.route.wifi") };
  if (on("tailscale") && companion.routes?.tailscale?.name) return { result: "ok", reason: t("remote.diagnosis.route.privateNetwork") };
  if (on("wifi")) return { result: "failed", reason: t("remote.diagnosis.route.noWifi"), next: [t("remote.diagnosis.next.joinWifi")] };
  return { result: "failed", reason: t("remote.diagnosis.route.off"), next: [t("remote.diagnosis.next.turnOn")] };
}

const ROUTES = ["wifi", "tailscale"] as const;

function factsOf(facts: RemoteAccessFacts): Array<[string, string]> {
  const { companion } = facts;
  const out: Array<[string, string]> = [];
  const add = (key: string, value: string | null | undefined) => {
    if (value) out.push([key, value]);
  };
  add("app", typeof facts.appVersion === "string" && VERSION.test(facts.appVersion) ? facts.appVersion : null);
  if (companion) {
    add("phone_link", companion.error ? "error" : companion.enabled ? "on" : "off");
    add("ways_on", ROUTES.filter((route) => companion.routes?.[route]?.on === true).join(",") || "none");
    add("wifi_address", hasWifiAddress(companion) ? "yes" : "no");
    add("encrypted", companion.e2e?.enabled === true ? "on" : "off");
    add("paired", String(Array.isArray(companion.devices) ? Math.min(companion.devices.length, 100) : 0));
  }
  if (facts.setupTimedOut) add("setup", "timed_out");
  return out;
}

/** Where this computer's remote access stands, step by step, from the state the desktop already has. */
export function diagnoseRemoteAccess(facts: RemoteAccessFacts): RemoteAccessDiagnosis {
  const computer = computerStep(facts.companion);
  const route = routeStep(facts);
  const evaluated: Array<[RemoteAccessStepId, string, Evaluated]> = [
    ["computer", t("remote.diagnosis.step.computer"), computer],
    ["route", t("remote.diagnosis.step.route"), route],
  ];
  const steps = evaluated.map(([id, label, step]): RemoteAccessStep => ({ id, label, result: step.result, reason: step.reason }));
  const first = evaluated.find(([, , step]) => step.result === "failed")?.[2];
  const waiting = steps.some((step) => step.result === "unchecked");
  return {
    headline: first?.reason ?? (route.result === "ok" ? route.reason : waiting ? t("remote.diagnosis.connecting") : t("remote.diagnosis.allClear")),
    steps,
    next: first?.next ?? [],
    facts: factsOf(facts),
    failed: Boolean(first),
  };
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
