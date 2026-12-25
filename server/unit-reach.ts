// The installation's one setting about groups (ADR 0014, item 3.2; Q699): what bots of different groups may do. Kept in the
// data folder beside the groups' contexts, and changed only through server/identity/org.ts, which asks who may.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";
import { UNIT_REACH_DEFAULT, UNIT_REACHES, type UnitReach } from "./unit-wall.ts";

export const UNIT_REACH_FILE = join(DATA_DIR, "unit-reach.json");
const fileSchema = z.object({ version: z.literal(1), reach: z.enum(UNIT_REACHES) });

export function createUnitReach(file: string = UNIT_REACH_FILE) {
  let cache: { stamp: string; reach: UnitReach } | null = null;
  return {
    /** Throws on a file that cannot be read, so no write ever replaces what it holds. */
    read(): UnitReach {
      const stat = statSync(file, { throwIfNoEntry: false });
      if (!stat) return UNIT_REACH_DEFAULT;
      const stamp = `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
      if (cache?.stamp !== stamp) cache = { stamp, reach: fileSchema.parse(JSON.parse(readFileSync(file, "utf8"))).reach };
      return cache.reach;
    },
    write(reach: UnitReach): void {
      writeFileAtomic(file, JSON.stringify({ version: 1, reach }), { mode: 0o600 });
      cache = null;
    },
  };
}

export type UnitReachStore = ReturnType<typeof createUnitReach>;

/** How the app_settings tool reads and changes it, set once by the server: the change is asked for a person, by their key. */
export interface UnitReachSetting {
  read(): UnitReach;
  write(person: string, reach: UnitReach): void;
}
let setting: UnitReachSetting | null = null;
export function readUnitReachWith(next: UnitReachSetting | null): void { setting = next; }
export const unitReachSetting = (): UnitReachSetting | null => setting;
