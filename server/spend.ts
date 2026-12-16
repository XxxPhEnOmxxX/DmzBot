// The monthly spend cap. It reads its total from the cap engine
// (usage-caps.ts) and adds its own warning threshold, admin notifications and a stop on every kind of turn.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AppConfig } from "./config.ts";
import { lineLocale, usdText } from "./language.ts";
import { serverLine } from "./server-lines.ts";
import { CAP_WARN_PERCENT, measure, monthKeyOf, noteUsage, periodEnd, resetUsageTotalsForTests, usageTotals } from "./usage-caps.ts";
import { userError } from "./user-errors.ts";

export interface SpendState {
  month: string;
  monthlyUsd: number;
  spentUsd: number;
  percent: number;
  warnAtPercent: number;
  warn: boolean;
  exceeded: boolean;
}

const DEFAULT_WARN_AT_PERCENT = CAP_WARN_PERCENT;

export function monthToDateSpend(dataDir: string, now = new Date()): number {
  return usageTotals(dataDir, now).server.month.usd;
}

export const noteSpend = noteUsage;
export const resetSpendCacheForTests = resetUsageTotalsForTests;

export function spendState(
  cfg: Pick<AppConfig, "budgets">,
  dataDir: string,
  now = new Date(),
): SpendState | null {
  const monthlyUsd = cfg.budgets?.monthlyUsd;
  if (typeof monthlyUsd !== "number" || !Number.isFinite(monthlyUsd) || monthlyUsd <= 0) return null;
  const spentUsd = monthToDateSpend(dataDir, now);
  const warnAtPercent = cfg.budgets?.warnAtPercent ?? DEFAULT_WARN_AT_PERCENT;
  const { percent, warn, reached } = measure(monthlyUsd, spentUsd, warnAtPercent);
  return { month: monthKeyOf(now), monthlyUsd, spentUsd, percent, warnAtPercent, warn, exceeded: reached };
}

function usd(value: number, language?: string): string {
  return usdText(value, Number.isInteger(Math.round(value * 1000) / 10) ? 2 : 3, language);
}

/** "2026-09" as English has it, else the month by name ("setembro de 2026"). */
function monthText(month: string, language: string | undefined): string {
  const locale = lineLocale(language), [year, index] = month.split("-").map(Number);
  return locale === "en-US" || !year || !index
    ? month
    : new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(year, index - 1, 1));
}

/** `language`: the conversation's. Only the amount a client fills into the refusal is written for it; the English (the
 * error's message, a stored row's name) stays as it is. */
export function assertWithinBudget(
  cfg: Pick<AppConfig, "budgets">,
  dataDir: string,
  now = new Date(),
  language?: string,
): void {
  const state = spendState(cfg, dataDir, now);
  if (!state?.exceeded) return;
  const { error, errorKey } = userError("serverError.spend.limitReached", { limit: usd(state.monthlyUsd) });
  throw Object.assign(
    new Error(error),
    { errorKey, errorParams: { limit: usd(state.monthlyUsd, language) } },
    // When the month rolls over and work may start again: a Bot API caller is told it as Retry-After.
    { status: 409, code: "spend_cap", resetsAt: periodEnd("month", now) },
  );
}

export type SpendAlert = "warn" | "cap";

interface AlertMarks {
  month: string;
  monthlyUsd: number;
  warn?: true;
  cap?: true;
}

const ALERTS_FILE = "alerts.json";

function readMarks(dataDir: string): AlertMarks | null {
  try {
    const value: unknown = JSON.parse(readFileSync(join(dataDir, "usage", ALERTS_FILE), "utf8"));
    if (typeof value !== "object" || value === null) return null;
    const marks = value as AlertMarks;
    return typeof marks.month === "string" && typeof marks.monthlyUsd === "number" ? marks : null;
  } catch {
    return null;
  }
}

function writeMarks(dataDir: string, marks: AlertMarks): void {
  try {
    mkdirSync(join(dataDir, "usage"), { recursive: true, mode: 0o700 });
    writeFileSync(join(dataDir, "usage", ALERTS_FILE), JSON.stringify(marks), { mode: 0o600 });
    unsavedMarks.delete(dataDir);
  } catch {
    unsavedMarks.add(dataDir);
  }
}

export function takeSpendAlert(dataDir: string, state: SpendState | null): SpendAlert | null {
  const pending = unsavedMarks.has(dataDir) ? memoryMarks.get(dataDir) : undefined;
  if (pending) writeMarks(dataDir, pending);
  if (!state || (!state.warn && !state.exceeded)) return null;
  const saved = memoryMarks.get(dataDir) ?? readMarks(dataDir);
  const marks: AlertMarks = saved && saved.month === state.month && saved.monthlyUsd === state.monthlyUsd
    ? saved
    : { month: state.month, monthlyUsd: state.monthlyUsd };
  const alert: SpendAlert | null = state.exceeded && !marks.cap ? "cap" : state.warn && !marks.warn && !marks.cap ? "warn" : null;
  if (!alert) return null;
  const next: AlertMarks = { ...marks, warn: true, ...(alert === "cap" ? { cap: true as const } : {}) };
  memoryMarks.set(dataDir, next);
  writeMarks(dataDir, next);
  return alert;
}
const memoryMarks = new Map<string, AlertMarks>();
const unsavedMarks = new Set<string>();

export function resetSpendAlertsForTests(): void {
  memoryMarks.clear();
  unsavedMarks.clear();
}

/** The notice to who holds usage.manage, in `language`: the app's, as the usage cap notices are. */
export function spendAlertText(alert: SpendAlert, state: SpendState, language?: string): { title: string; body: string } {
  const params = { spent: usdText(state.spentUsd, 2, language), limit: usd(state.monthlyUsd, language), month: monthText(state.month, language), percent: state.percent };
  return alert === "cap"
    ? { title: serverLine(language, "server.spend.capTitle"), body: serverLine(language, "server.spend.capBody", params) }
    : { title: serverLine(language, "server.spend.warnTitle", params), body: serverLine(language, "server.spend.warnBody", params) };
}
