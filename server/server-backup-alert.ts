// The warning of a failed backup (2026-12-27-08). The server cannot see its host's timer: deploy/backup.sh writes how
// each run ended in a folder of root's, which compose.yaml mounts here read-only.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const BACKUP_STATUS_DIR = "/run/dmz-backup";
export const BACKUP_STATUS_DIR_ENV = "DMZ_BACKUP_STATUS_DIR";
export const BACKUP_CHECK_MS = 30_000;
/** The last failure already told of, in the data folder: a restart does not repeat it. */
const TOLD_FILE = "backup-alert.json";

export interface BackupAlertOptions {
  dir: string;
  dataDir: string;
  /** Who is warned: the keys of the people who manage bots. */
  managers(): string[];
  notify(person: string): void;
}

function read(path: string): string {
  try { return readFileSync(path, "utf8"); } catch { return ""; }
}

/** When the recorded run failed, in seconds; null when it did not or nothing says so. */
function failedAt(text: string): string | null {
  return /^result=failed$/m.test(text) ? /^at=(\d{1,12})$/m.exec(text)?.[1] ?? null : null;
}

export function createBackupAlert(options: BackupAlertOptions) {
  const file = join(options.dataDir, TOLD_FILE);
  let told: string | null = null;
  try { told = String((JSON.parse(read(file)) as { at?: unknown }).at); } catch { /* nothing told yet */ }

  function check(): void {
    const at = failedAt(read(join(options.dir, "last")));
    if (at === null || at === told) return;
    const people = options.managers();
    if (!people.length) return;
    for (const person of people) options.notify(person);
    told = at;
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify({ at }), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
    } catch (error) {
      console.warn("backup: could not keep that its failure was told", error);
    }
  }

  return {
    check,
    /** Reads now and then every BACKUP_CHECK_MS; the timer does not keep the process alive. */
    start(): void {
      check();
      setInterval(check, BACKUP_CHECK_MS).unref();
    },
  };
}
