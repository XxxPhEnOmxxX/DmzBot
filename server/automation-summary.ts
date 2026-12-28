// What of another person's automation goes to who sees only its summary (ADR 0027): that it exists, when it runs, whose
// it is and how it goes. Each field is picked by name, so one added to a routine, webhook or app event later stays out.

import { redactSecretsInText } from "./redact.ts";
import { serverLine } from "./server-lines.ts";

const KEPT = [
  "id", "name", "botId", "botIds", "createdBy", "createdAt", "updatedAt", "enabled", "pausedReason", "unconfirmed", "heldFor",
  // when it runs
  "target", "runOn", "schedule", "durationMinutes", "nextRunAt", "delivery", "app", "appName", "event", "eventName",
  // how it goes
  "failureStreak", "noStartStreak", "weekRuns", "skippedRuns", "lastSkippedAt", "lastReceivedAt", "deliveryCount",
  "received", "filtered", "skipped", "lastEventAt",
] as const;

type Held = Record<string, unknown>;
const pick = (from: Held, keys: readonly string[]): Held =>
  Object.fromEntries(keys.filter((key) => from[key] !== undefined).map((key) => [key, from[key]]));

export function automationSummary<T extends object>(item: T): T & { contentHidden: true } {
  const { remote, problem } = item as { remote?: Held; problem?: Held };
  return {
    ...pick(item as Held, KEPT),
    ...(remote ? { remote: pick(remote, ["state"]) } : {}),
    ...(problem ? { problem: { ...pick(problem, ["kind", "at"]), ...(problem.text !== undefined ? { text: "" } : {}) } } : {}),
    contentHidden: true,
  } as unknown as T & { contentHidden: true };
}

/** The receipt of a change to an automation seen only in summary: what was changed, not what it says. */
export function summaryReceipt(name: string, botName: string, language: string | undefined): string {
  return serverLine(language, "server.automations.receipt.hidden", { bot: botName, name: redactSecretsInText(name) });
}

/** The same for a routine's card, which says when it runs on its own lines. */
export function summaryCard(actionDetail: string, line: string, name: string, schedule: string, language: string | undefined): { summary: string; detail: string } {
  return { summary: line, detail: [`Action: ${actionDetail}`, `Name: ${name}`, `Schedule: ${schedule}`, serverLine(language, "server.automations.receipt.leftOut")].join("\n") };
}

/** What starting or testing another person's run answers: which run, and its state. */
export function runReceipt<T extends object>(run: T): T {
  return pick(run as Held, ["id", "routineId", "botId", "status"]) as T;
}
