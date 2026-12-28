// After a backup is put back, what bots start by themselves is held until an administrator lets it (2026-12-27-97, E14):
// the backup may be from before someone asked for no more. deploy/restore.sh leaves the mark; a copy put back by hand does not.
import { lstatSync, rmSync } from "node:fs";
import { join } from "node:path";

export const MESSENGERS_RESTORED_FILE = "messengers-restored";

export interface RestoredDeps {
  dataDir: string;
  /** Whether the person administers the channels of the organization. */
  administers(by: string): boolean;
  record(by: string): void;
}

export function createRestored({ dataDir, administers, record }: RestoredDeps) {
  const mark = join(dataDir, MESSENGERS_RESTORED_FILE);
  /** When it cannot be told, it is held. */
  const heldAfterRestore = (): boolean => {
    try { lstatSync(mark); return true; }
    catch (error) { return (error as NodeJS.ErrnoException).code !== "ENOENT"; }
  };
  return {
    heldAfterRestore,
    /** Written down first: nothing is let without it. */
    release(by: string): "released" | "not-held" | "forbidden" {
      if (!administers(by)) return "forbidden";
      if (!heldAfterRestore()) return "not-held";
      record(by);
      rmSync(mark, { recursive: true });
      return "released";
    },
  };
}
export type Restored = ReturnType<typeof createRestored>;
