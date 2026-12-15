// `pnpm dev:seed`: signs the owner and one person into the identity.db of the dev data folder (DMZ_DATA_DIR, the
// folder `pnpm dev:server --server-mode` runs on; it refuses to run without one) and writes their sessions beside it, in dev-session.json, for
// Vite's proxy (scripts/dev-proxy.ts). Run it after `pnpm dev:server --server-mode` has started once; run it again for
// fresh sessions. It prints who it seeded, never a session. Delete dev-session.json to go back to the plain proxy.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { devServerModeDataDir } from "../server/data-dir.ts";
import { seedIdentity } from "../server/testing/server-fixture.ts";
import { EVERYDAY_PERMISSIONS } from "../shared/identity/permissions.ts";
import { DEV_SESSION_FILE } from "./dev-proxy.ts";

/** The address `pnpm dev:server --server-mode` answers as (server/dev-server.ts). */
export const DEV_PUBLIC_URL = "https://dmz.example.test";
const OWNER = "owner@acme.test";
const MEMBER = "ana@acme.test";

/** Seeds both people into `dataDir` and writes the session file; returns its path. */
export function seedDevSession(dataDir: string): string {
  const [owner, member] = seedIdentity({ dataDir, people: [
    { profile: "owner", email: OWNER, name: "Owner" },
    { permissions: [...EVERYDAY_PERMISSIONS], profileName: "Everyday (dev)", email: MEMBER, name: "Ana" },
  ] });
  const file = join(dataDir, DEV_SESSION_FILE);
  writeFileSync(file, `${JSON.stringify({
    publicUrl: DEV_PUBLIC_URL,
    owner: { email: OWNER, cookie: owner!.cookie },
    member: { email: MEMBER, cookie: member!.cookie },
  }, null, 2)}\n`, { mode: 0o600 });
  return file;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let dataDir: string | null = null;
  try {
    dataDir = devServerModeDataDir(process.env, "pnpm dev:seed");
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
  if (dataDir) {
    const file = seedDevSession(dataDir);
    console.log(JSON.stringify({ ok: true, file, owner: OWNER, member: MEMBER, as: "owner; DMZ_DEV_AS=member pnpm dev for the person" }, null, 2));
  }
}
