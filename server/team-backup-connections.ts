// What a restored bot starts with (2026-12-27-89). Security invariant: its limits and its floor are settled first, and of the
// connections its file lists it gets only those whoever restores it may connect to it now. The file gives nothing by itself:
// the rest is written down as missing. The summary before restoring is this same answer, with nothing saved.
import { type ConnectionId, connectionsOf } from "../shared/connections.ts";
import type { BackupBot } from "../shared/team-backup.ts";
import * as connections from "./connections.ts";
import { connectAllowed, type Connecting, type MissingConnection } from "./host/may-connect.ts";
import { neverWiderThan, type ProfileOff } from "./never-wider.ts";
import type { BotRecord } from "./store.ts";
import { restoredLimits } from "./team-backup-fields.ts";

/** Whoever restores the file, as they stand when asked. */
export interface Restoring {
  /** Toward one bot; null for one that does not exist yet. */
  who(bot: string | null): Connecting;
  /** What the administrator's default takes away that they cannot set aside, as from any bot they make. */
  held: Partial<BotRecord> | null;
  /** The part of it that stays as a floor under the bot. */
  floor: BotRecord["managerLimits"];
  profileOff: ProfileOff;
  /** Writes down what is missing. */
  open(bot: string, items: readonly ConnectionId[]): void;
}
/** What one bot gets back and what it will be missing, for whoever restores it to read. */
export interface Reconnected { name: string; connected: ConnectionId[]; missing: MissingConnection[] }

type Source = Pick<BackupBot, "name" | "connections" | "browser" | "computer" | "managerLimits"> & Parameters<typeof restoredLimits>[0];
type Has = Pick<typeof connections, "hasBrowser" | "hasComputer">;

/** Security: what `bot` takes to be held as one made by whoever brings it is (routes/bots-create.ts): the administrator's
 * default and, under it, the floor. */
export const heldTo = (bot: Partial<BotRecord>, { held, floor, profileOff }: Pick<Restoring, "held" | "floor" | "profileOff">): Partial<BotRecord> =>
  (held ? neverWiderThan(bot, { ...held, ...(floor ? { managerLimits: floor } : {}) }, profileOff) : {});

/** `bot`: what its record already says, its owner above all. */
export function restoredStart(source: Source, bot: Partial<BotRecord>, restoring: Restoring | undefined, has: Has = connections): { patch: Partial<BotRecord>; connected: ConnectionId[]; missing: MissingConnection[] } {
  const patch: Partial<BotRecord> = {
    ...restoredLimits(source), browser: source.browser ? undefined : source.browser, computer: source.computer === "off" ? "off" : undefined,
    ...(source.managerLimits ? { managerLimits: source.managerLimits } : {}),
  };
  if (restoring) Object.assign(patch, heldTo(patch, restoring));
  // A computer that was off comes back off, with nothing to connect.
  const wanted = connectionsOf(source).filter((id) => id !== "computer" || source.computer !== "off");
  const start = connectOrClose(restoring?.who(bot.id ?? null) ?? null, { ...bot, ...patch } as BotRecord, wanted, restoring?.profileOff ?? (() => []), has);
  delete patch.connections;
  return { patch: { ...patch, ...start.patch }, connected: start.connected, missing: start.missing };
}

/** Connects what `who` may of a list somebody else brought, and nothing when there is nobody. */
export function connectOrClose(who: Connecting | null, bot: BotRecord, wanted: readonly ConnectionId[], profileOff: ProfileOff, has: Has = connections): { patch: Partial<BotRecord>; connected: ConnectionId[]; missing: MissingConnection[] } {
  const { connected, missing } = who && wanted.length ? connectAllowed(who, bot, wanted, profileOff) : { connected: [], missing: [] };
  const patch: Partial<BotRecord> = {};
  if (connected.length) patch.connections = connected;
  // Until connections have effect, a bot with none is read as one with them all: what is not connected is closed by itself.
  if (!connected.includes("browser") && has.hasBrowser({})) patch.browser = false;
  if (!connected.includes("computer") && has.hasComputer({})) patch.computer = "off";
  return { patch, connected, missing };
}
