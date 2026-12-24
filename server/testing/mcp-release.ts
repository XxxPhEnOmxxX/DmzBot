// The company's releases (ADR 0025) for a test server: written straight into its identity.db, as there is no route that
// releases yet and a test's server has a data folder of its own. The server reads them on each use.
import type { DatabaseSync } from "node:sqlite";

import { botTarget, mcpResource } from "../../shared/resource-grants.ts";
import { openIdentityDb } from "../identity/db.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";

/** Releases each of `names` to every bot, or to the bot `botId`, in an open identity.db. */
export function releaseMcpServersIn(db: DatabaseSync, names: readonly string[], botId?: string): void {
  const grants = createResourceGrants(db);
  for (const name of names) grants.grant(mcpResource(name), botId ? botTarget(botId) : "all", "system");
}

/** The same, on the identity.db of the server whose data folder is `dataDir`. */
export function releaseMcpServers(dataDir: string, names: readonly string[], botId?: string): void {
  const db = openIdentityDb(dataDir);
  try {
    releaseMcpServersIn(db, names, botId);
  } finally {
    db.close();
  }
}

/** For a test that is about something else than releases: every server released to every bot. */
export const EVERY_SERVER_RELEASED = { granted: () => true, grant: () => false, revoke: () => "not-granted" as const, forgetResource: () => {}, forgetBot: () => {}, subscribe: () => () => {} };
