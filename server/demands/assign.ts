// What was asked of a group and nobody has yet (R5 Q2, Q3; ADR 0036): its leader is woken once to give it out, and what
// they left by the next check, or a group with no leader, goes by the group's own rule. Nobody able: it stays due.
import type { Demand } from "../../shared/demands.ts";
import type { GroupWorkPick, GroupWorkType } from "../../shared/org.ts";
import { pickBot } from "../event-channels/distribute.ts";
import type { DemandStore } from "./store.ts";

export interface GroupRule { pick: GroupWorkPick; types: readonly GroupWorkType[] }
/** `open`: what it has open. `lastAt`: when it last got something of the group; null: never. */
export interface GroupMember { id: string; name: string; open: number; lastAt: number | null }

const plain = (label: string): string => label.trim().toLowerCase();

/** Of those that can take it. Null: nobody. */
export function pickMember({ pick, types }: GroupRule, label: string, members: readonly GroupMember[]): string | null {
  const named = pick === "type" ? types.find(({ type }) => plain(type) === plain(label)) : undefined;
  const able = named ? members.filter(({ id }) => named.bots.includes(id)) : members;
  return pickBot(pick === "order" ? "round-robin" : "load", able.map(({ id, open, lastAt }) => ({ id, open, lastAt, free: true })));
}

export interface GroupWorkDeps {
  demands: Pick<DemandStore, "list" | "count" | "events">;
  now(): number;
  rule(unit: string): GroupRule;
  leaderOf(unit: string): string | null;
  /** The bots of the group that are not paused and that whoever asked still gets to. */
  members(demand: Demand): readonly { id: string; name: string }[];
  /** True once the turn began, null while the leader is only busy, false when they cannot be asked. */
  wakeLeader(leader: string, demand: Demand, members: readonly GroupMember[]): Promise<boolean | null>;
  give(demand: Demand, bot: string): void;
}

export function createGroupWork(deps: GroupWorkDeps) {
  const { demands } = deps;
  const asked = (id: string): boolean => demands.events(id).findLast(({ kind }) => kind === "woken" || kind === "reopened")?.kind === "woken";
  return {
    async due(demand: Demand): Promise<void> {
      const { id, unit, label } = demand;
      if (demand.status !== "unassigned" || unit === null) return;
      const members = deps.members(demand).map(({ id: bot, name }): GroupMember => ({
        id: bot, name, open: demands.count({ owner: bot, open: true }),
        lastAt: demands.list({ owner: bot, unit }).reduce<number | null>((last, { createdAt }) => Math.max(last ?? 0, createdAt), null),
      }));
      if (members.length === 0) return;
      const leader = deps.leaderOf(unit);
      if (leader !== null && !asked(id) && await deps.wakeLeader(leader, demand, members) !== false) return;
      const bot = pickMember(deps.rule(unit), label, members);
      if (bot !== null) deps.give(demand, bot);
    },
  };
}
