// Whoever restores a team backup, as they stand at this moment (2026-12-27-89). Security invariant: they are held to the
// administrator's default as when they make a bot (routes/bots-create.ts), and what they may connect is asked of each bot.
import { respondsForBot } from "../bot-responsibility.ts";
import type { AppConfig } from "../config.ts";
import type { ConnectionRequests } from "../connection-requests.ts";
import { floorOf } from "../manager-limits.ts";
import { newBotStart } from "../new-bot-start.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import type { Store } from "../store.ts";
import type { Restoring } from "../team-backup-connections.ts";

export interface RestoringDeps {
  cfg: Pick<AppConfig, "newBotDefaults">;
  store: Pick<Store, "profileOff">;
  connectionRequests: Pick<ConnectionRequests, "open">;
}

export const createRestoring = ({ cfg, store, connectionRequests }: RestoringDeps) => (auth: RequestAuth): Restoring => {
  const person = auth.kind === "session" ? personKey(auth.session) : undefined, { held } = newBotStart(auth, cfg.newBotDefaults, undefined);
  return {
    who: (bot) => ({ person: person ?? null, holds: (permission) => may(auth, permission), edits: person !== undefined, responds: bot !== null && respondsForBot(person, bot) }),
    held,
    floor: held && !may(auth, "bots.manage") ? floorOf(held) : undefined,
    profileOff: store.profileOff ?? (() => []),
    open: (bot, items) => void connectionRequests.open(bot, items, "backup"),
  };
};
