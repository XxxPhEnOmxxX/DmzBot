// Whether what happened in a group wakes the bot of a trigger (2026-12-27-99). Security invariant: this is the only place
// that says so, and what is not known for certain fires nothing.
import type { TriggerKind } from "../../shared/messenger-triggers.ts";
import type { GroupMode } from "../../shared/messengers.ts";

export interface TriggerNews {
  is: "text" | "joined";
  forwarded: boolean;
  /** Of the channel's own account. */
  ownNumber: boolean;
  /** Of the account of another channel of this server; null when that could not be told. */
  ownBot: boolean | null;
  /** From a person linked here who may use the bot. */
  linked: boolean;
}

export function firesOn(
  trigger: { kind: TriggerKind; on: boolean },
  news: TriggerNews,
  /** `follows`: the trigger's bot is the one that reads the group. The others are there only to be called. */
  group: { active: boolean; mode: GroupMode; follows: boolean },
): boolean {
  if (!trigger.on || !group.active || !group.follows || (group.mode !== "follows" && group.mode !== "acts")) return false;
  if (news.ownNumber || news.ownBot !== false) return false;
  if (trigger.kind === "word") return news.is === "text" && !news.forwarded && news.linked;
  return trigger.kind === "newcomer" && news.is === "joined";
}
