// What a bot that another bot creates is born connected to (2026-12-27-89): what was asked, that the creator has and
// the turn's person may connect. Security invariant: a bot never gives more than it has nor more than that person may,
// and with nobody watching it gives nothing unless the automation was given access beforehand.
import { BORN_CONNECTION_IDS, CONNECTION_IDS, type ConnectionId } from "../../shared/connections.ts";
import type { ProfileOff } from "../never-wider.ts";
import type { BotRecord } from "../store.ts";
import { connectAllowed, type Connecting, type MissingConnection } from "./may-connect.ts";

export interface Born {
  asked: readonly ConnectionId[];
  creator: readonly ConnectionId[];
  who: Connecting;
  bot: BotRecord;
  /** Nobody is watching the turn. */
  unattended: boolean;
  /** The automation's mandate gives access (ADR 0021). */
  givesAccess: boolean;
}
export type BornMissing = Pick<MissingConnection, "item"> & { because: MissingConnection["because"] | "creator" | "automation"; who: MissingConnection["who"] };

export function bornConnections({ asked, creator, who, bot, unattended, givesAccess }: Born, profileOff: ProfileOff): { connected: ConnectionId[]; missing: BornMissing[] } {
  const why = (item: ConnectionId): BornMissing["because"] | null =>
    !BORN_CONNECTION_IDS.includes(item) ? "computer" : !creator.includes(item) ? "creator" : unattended && !givesAccess ? "automation" : null;
  const refused = asked.flatMap((item): BornMissing[] => {
    const because = why(item);
    return because ? [{ item, because, who: because === "computer" ? "bots.trust" : "manages-bot" }] : [];
  });
  const allowed = connectAllowed(who, bot, asked.filter((item) => !why(item)), profileOff);
  return { connected: allowed.connected, missing: [...refused, ...allowed.missing].sort((a, b) => CONNECTION_IDS.indexOf(a.item) - CONNECTION_IDS.indexOf(b.item)) };
}
