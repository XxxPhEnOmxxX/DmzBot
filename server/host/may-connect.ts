// Who may connect what to a bot (2026-12-27-89), as data: the bot's creation, its restore and the two operations ask here,
// and nothing else puts an id in `connections`. Security invariant: connecting never goes past what who manages the bot
// closed, and what cannot be told is a no.
import { botOwner } from "../../shared/bot-owner.ts";
import { CONNECTION_IDS, isConnectableSkill, type ConnectionId } from "../../shared/connections.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { ProfileOff } from "../never-wider.ts";
import type { BotRecord } from "../store.ts";

/** The one who connects, as they stand toward the bot at this moment. */
export interface Connecting {
  /** Null for a turn with nobody behind it. */
  person: string | null;
  holds(permission: Permission): boolean;
  /** They may edit the bot. */
  edits: boolean;
  /** They answer for the bot's group. */
  responds: boolean;
}
/** `who`: whom to ask instead, as the Studio says it of an action. */
export type MayConnect = { ok: true } | { ok: false; because: "edits" | "browser" | "computer" | "manager-limit"; who: "manages-bot" | "bots.trust" };
type As = "manager" | "owner" | "editor";
type Kind = "capability" | "browser" | "computer";

/** Everyone who may connect each, and the permission it takes besides. */
const BY: Record<Kind, { as: readonly As[]; also?: Permission }> = {
  capability: { as: ["manager", "owner", "editor"] },
  browser: { as: ["manager", "owner"] },
  computer: { as: ["manager"], also: "bots.trust" },
};
const kindOf = (item: ConnectionId): Kind => (item === "browser" || item === "computer" ? item : "capability");

/** Whether what they close on the bot is a limit its owner does not go past, which they alone take back (bot-floor.ts). */
export const setsItsFloor = (who: Connecting, bot: BotRecord): boolean =>
  who.person !== null && (who.holds("bots.manage") || (who.responds && botOwner(bot) !== who.person));

/** By which limits who manages the bot closed it: the switch in the bot, or the profile they chose for it. */
export function closedByManager(bot: BotRecord, item: ConnectionId, profileOff: ProfileOff): ("switch" | "profile")[] {
  const floor = bot.managerLimits;
  if (!floor || item === "computer" || isConnectableSkill(item)) return [];
  if (item === "browser") return floor.browser === false ? ["switch"] : [];
  return [
    ...((floor.toolsOff as readonly string[] | undefined)?.includes(item) ? ["switch" as const] : []),
    ...(profileOff(floor).includes(item) && !(floor.toolsOn as readonly string[] | undefined)?.includes(item) ? ["profile" as const] : []),
  ];
}

export function mayConnect(who: Connecting, bot: BotRecord, item: ConnectionId, profileOff: ProfileOff): MayConnect {
  const kind = kindOf(item), { as, also } = BY[kind], owns = who.person !== null && botOwner(bot) === who.person;
  const is: Record<As, boolean> = { manager: who.person !== null && (who.holds("bots.manage") || who.responds), owner: owns, editor: who.person !== null && who.edits };
  if (!as.some((one) => is[one]) || (also && !who.holds(also))) {
    return { ok: false, because: kind === "capability" ? "edits" : kind, who: also === "bots.trust" ? "bots.trust" : "manages-bot" };
  }
  return !setsItsFloor(who, bot) && closedByManager(bot, item, profileOff).length ? { ok: false, because: "manager-limit", who: "manages-bot" } : { ok: true };
}

/** What is missing of a list, and whom to ask for it. */
export type MissingConnection = { item: ConnectionId } & Omit<Extract<MayConnect, { ok: false }>, "ok">;
/** Security: the one rule for a whole list, whoever brings it: a new bot's, a backup's, a model's. */
export function connectAllowed(who: Connecting, bot: BotRecord, wanted: readonly ConnectionId[], profileOff: ProfileOff): { connected: ConnectionId[]; missing: MissingConnection[] } {
  const missing = wanted.flatMap((item): MissingConnection[] => { const answer = mayConnect(who, bot, item, profileOff); return answer.ok ? [] : [{ item, because: answer.because, who: answer.who }]; });
  return { connected: CONNECTION_IDS.filter((id) => wanted.includes(id) && !missing.some(({ item }) => item === id)), missing };
}
