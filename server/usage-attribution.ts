// Who a usage row was spent for, and in which department. Work a teammate did for a delegating turn names the person
// whose turn started the job, followed down the trace's parent links; the department is the bot's when the row is booked, so moving a bot later never
// rewrites what was spent.
import { unitName } from "./unit-access.ts";
import type { UsageRow } from "./usage-ledger.ts";

const REMEMBERED_TURNS = 5_000;

export interface UsageAttributionDeps {
  /** The bot's department now; blank or missing is none. */
  section(botId: string): string | undefined;
  /** The bot's group now; a row of a grouped bot is the group's, not a department's. */
  group?(botId: string): { id: string; name: string } | undefined;
  /** What started the conversation's current turn: a parent still running has no row yet. */
  threadTrigger?(threadId: string): UsageRow["trigger"] | undefined;
}

/** The group a bot's row is booked to, with its name as it is now. */
export const bookingGroup = (bot: { unitId?: string } | null | undefined): { id: string; name: string } | undefined =>
  bot?.unitId ? { id: bot.unitId, name: unitName(bot.unitId) ?? bot.unitId } : undefined;

export function createUsageAttribution(deps: UsageAttributionDeps) {
  const turnPerson = new Map<string, string>();
  const remember = (turnId: string | undefined, email: string | undefined) => {
    if (!turnId || !email) return;
    turnPerson.delete(turnId);
    turnPerson.set(turnId, email);
    if (turnPerson.size > REMEMBERED_TURNS) turnPerson.delete(turnPerson.keys().next().value!);
  };
  return <Row extends Pick<UsageRow, "botId" | "trigger" | "turnId" | "parent">>(row: Row): Row & Pick<UsageRow, "section" | "unit" | "unitName"> => {
    const group = deps.group?.(row.botId);
    const section = group ? undefined : deps.section(row.botId)?.trim();
    let trigger = row.trigger;
    if (trigger.kind !== "user" && trigger.kind !== "routine" && !trigger.email && row.parent) {
      // A teammate can finish before the turn that delegated to it is booked.
      const parentTrigger = deps.threadTrigger?.(row.parent.threadId);
      const email = turnPerson.get(row.parent.turnId) ?? (parentTrigger ? personOf(parentTrigger) : undefined);
      if (email) trigger = { ...trigger, email };
    }
    remember(row.turnId, personOf(trigger));
    return { ...row, trigger, ...(section ? { section } : {}), ...(group ? { unit: group.id, unitName: group.name } : {}) };
  };
}

/** The person a row was spent for, if any. */
export function personOf(trigger: UsageRow["trigger"]): string | undefined {
  return trigger.email;
}
