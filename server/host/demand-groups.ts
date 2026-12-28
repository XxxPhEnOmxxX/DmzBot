// What this server knows of giving out what a group was asked (demands/assign.ts): who can take it, who leads the group,
// and what of it the leader may read. Privacy: they read what was written for the group, and only its kind when it came
// by an outsider's line, says something of the conversation it was written in that may not leave it, or would be read on an
// AI that keeps tools of its own (lead-turn.ts).
import type { Demand } from "../../shared/demands.ts";
import { createGroupWork, type GroupRule } from "../demands/assign.ts";
import type { DemandCommands } from "../demands/commands.ts";
import { giveOutKey } from "../demands/group-line.ts";
import type { DemandLifecycle } from "../demands/lifecycle.ts";
import type { DemandBot } from "../demands/view.ts";
import { giveOutPrompt } from "../demands/wake-prompt.ts";
import { mentionsKey, type SeenValues } from "../work-lines/key-guard.ts";
import type { DemandsHost } from "./demands-host.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface DemandGroupsDeps {
  life: DemandLifecycle;
  lines: Pick<WorkLinesHost, "registry">;
  demands: Pick<DemandsHost, "lead" | "held">;
  give: DemandCommands["give"];
  rule(unit: string): GroupRule;
  leaderOf(unit: string): string | null;
  bots(): readonly (DemandBot & { id: string })[];
  uses(person: string, bot: string): boolean;
  /** What this conversation had that may not leave it (line-review.ts); null when that cannot be known. */
  seen(thread: string): SeenValues | null;
  /** Whether this leader's AI goes without tools of its own there (lead-turn.ts). */
  mayTell(leader: string): boolean;
}

export function createDemandGroups({ life, lines, demands, give, rule, leaderOf, bots, uses, seen, mayTell }: DemandGroupsDeps) {
  function textFor({ id, title, need, rootLine }: Demand): { title: string; need: string } | null {
    if (rootLine === undefined || (rootLine !== null && rootLine.origin !== "person" && rootLine.origin !== "room")) return null;
    if (life.wordsLost(id)) return null;
    for (const thread of life.writtenIn(id)) { const values = seen(thread); if (!values || mentionsKey(`${title}\n${need}`, values, "")) return null; }
    return { title, need };
  }
  return createGroupWork({
    demands: life.demands, now: Date.now, rule, leaderOf, give,
    members({ unit, person, requester }) {
      const asks = person ?? (requester.kind === "person" ? requester.ref : null);
      return bots().filter((bot) => bot.unit === unit && bot.personal === null && !demands.held(bot.id) && (asks === null || uses(asks, bot.id)));
    },
    async wakeLeader(leader, demand, members) {
      const registry = lines.registry();
      return registry ? await demands.lead(leader, registry.lineFor(giveOutKey(leader, demand)), giveOutPrompt(demand, mayTell(leader) ? textFor(demand) : null, members), demand) : null;
    },
  });
}
