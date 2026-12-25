// Releases a company app to a bot on a fixture's server, written where the server reads it at each use. For a test of
// something else that needs the app; the screens and tools that release are tested on their own.
import type { DatabaseSync } from "node:sqlite";

import { appResource, botTarget } from "../../shared/resource-grants.ts";
import { openIdentityDb } from "../identity/db.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";

/** On an identity.db already open (identity-server.ts `database`). */
export const grantAppIn = (db: DatabaseSync, botId: string, app: string): void => {
  createResourceGrants(db).grant(appResource(app), botTarget(botId), "cli");
};

function write(dataDir: string, change: (db: DatabaseSync) => void): void {
  const db = openIdentityDb(dataDir);
  try { change(db); } finally { db.close(); }
}

export const grantApp = (dataDir: string, botId: string, app: string): void => write(dataDir, (db) => grantAppIn(db, botId, app));
export const revokeApp = (dataDir: string, botId: string, app: string): void =>
  write(dataDir, (db) => { createResourceGrants(db).revoke(appResource(app), botTarget(botId), "cli"); });
