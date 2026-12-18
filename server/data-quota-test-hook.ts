// The data quota's test build hook (2026-12-12-09, Task 1): a server-mode test hands the server the data volume's
// reading in a file (DMZ_TEST_DISK_READING), read again every TEST_DISK_REFRESH_MS, so it can fill the disk without
// filling one. SECURITY: as the bot box's hook (bot-box/test-box-hook.ts), it takes a build without the release mark:
// the server bundle defines the mark, so in every release built from it this code is gone and the variable is never
// read. In a server run from source it changes only what the quota believes, and it says so in the log.
import { readFile } from "node:fs/promises";

import type { VolumeReading } from "./data-quota.ts";

declare const __DMZ_RELEASE_BUILD__: boolean | undefined;

export const TEST_DISK_READING_ENV = "DMZ_TEST_DISK_READING";
export const TEST_DISK_REFRESH_MS = 200;

/** The reader and its pace for createDataQuota; null in a release build (whose environment it does not read) and when
 * the variable is not set. Everything it reads is written inside it, so the release build's dead branch takes it all. */
export function testDiskReading(env: NodeJS.ProcessEnv, log: (line: string) => void = console.error): { read: (dir: string) => Promise<VolumeReading>; refreshMs: number } | null {
  if (typeof __DMZ_RELEASE_BUILD__ !== "undefined" && __DMZ_RELEASE_BUILD__) return null;
  const file = env.DMZ_TEST_DISK_READING;
  if (!file) return null;
  log("data disk: TEST BUILD HOOK ACTIVE - the data disk's reading comes from a file, not from the disk. This server is for tests only.");
  return { read: async () => JSON.parse(await readFile(file, "utf8")) as VolumeReading, refreshMs: TEST_DISK_REFRESH_MS };
}
