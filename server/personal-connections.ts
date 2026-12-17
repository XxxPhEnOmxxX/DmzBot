// Personal connections in server mode (2026-12-17-21): whether this server may hold them at all, and the installation's own
// id, from which each person's Composio user is made (Q270, amended: never an e-mail, never the company root's id).
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { mustPassFailures } from "../shared/bot-sandbox.ts";
import { writeFileAtomic } from "./atomic.ts";
import { botBox, type BoxReport } from "./bot-box/box.ts";

type Box = Pick<BoxReport, "box" | "checks">;

/** Security invariant (decisions.md#cinco-pontos-antes-do-4b): everything that mounts a person's bridge, takes an account
 * or keeps a person's credential asks here first. Yes only where the bot box is on and its self-check answered with every
 * must-pass check passed: nothing else keeps the bots from `people-connections/` and config.json (ADR 0012, section 3).
 * The box's own report, not its Settings line, which a box turned on by DMZ_BOT_BOX=1 does not have. */
export function personalConnectionsAvailable(report: Box = botBox.report()): boolean {
  const { box, checks } = report;
  return box === "bwrap" && checks !== null && !checks.error && checks.total > 0 && mustPassFailures(checks.failed).length === 0;
}

/** The box is on and its self-check hasn't answered, as in the first seconds of a start: not yet, rather than no. */
export function personalConnectionsChecking(report: Box = botBox.report()): boolean {
  return report.box === "bwrap" && report.checks === null;
}

export const INSTALLATION_ID_FILE = "installation-id.json";
const installationSchema = z.object({ v: z.literal(1), id: z.string().regex(/^in_[0-9a-f]{32}$/) });

/** Drawn once and kept in the data folder, which backups carry. A file that can't be read throws rather than being
 * replaced: another id would leave every person's connections behind. */
export function installationId(dataDir: string): string {
  const file = join(dataDir, INSTALLATION_ID_FILE);
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const id = `in_${randomBytes(16).toString("hex")}`;
    writeFileAtomic(file, `${JSON.stringify({ v: 1, id })}\n`, { mode: 0o600 });
    return id;
  }
  try {
    return installationSchema.parse(JSON.parse(raw)).id;
  } catch {
    throw new Error(`${INSTALLATION_ID_FILE} can't be read: restore it from a backup rather than removing it, or every person has to connect their apps again.`);
  }
}
