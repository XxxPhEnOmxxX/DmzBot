// `dmzbot messengers sign-out --all`, run by deploy/restore.sh with the server stopped (2026-12-27-95, U5a): the session a
// backup brings back is behind, so it opens no new message and may fight the one still in use.
// Security invariant: it asks for no key. One that is missing now may be put back later, and the session would open again.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";

import { cliCommand } from "../cli-invocation.ts";
import { defaultDataDir } from "../data-dir.ts";
import { appendAudit } from "../identity/audit.ts";
import type { IdentityCliIo } from "../identity/cli.ts";
import { openIdentityDb, withTransaction } from "../identity/db.ts";
import { channelNamed } from "../identity/messengers.ts";
import { startRefusal } from "../identity/server-mode.ts";
import { MESSENGERS_DB_FILE } from "./db.ts";

const defaultIo: IdentityCliIo = { env: process.env, log: (line) => console.log(line), error: (line) => console.error(line) };

/** Ends every session kept in parts, and leaves its channel waiting for someone to connect it; the rest of what the
 * connection kept goes when the server starts (supervisor.ts). A credential someone typed is still good, and stays. */
function signOut(file: string, record: (channels: string[]) => void): number {
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON; BEGIN IMMEDIATE");
    // Before version 3 no session was kept in parts.
    const kept = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'sessions'").get();
    const channels = kept ? db.prepare("SELECT DISTINCT channel FROM sessions ORDER BY channel").all().map(({ channel }) => String(channel)) : [];
    const refuse = channels.length ? db.prepare("INSERT INTO refusals (channel, why, at) VALUES (?, 'signed-out', ?) ON CONFLICT (channel) DO UPDATE SET why = excluded.why, at = excluded.at") : null;
    for (const channel of channels) refuse!.run(channel, Date.now());
    if (channels.length) db.exec("DELETE FROM sessions");
    record(channels);
    db.exec("COMMIT");
    return channels.length;
  } finally { db.close(); }
}

export function runMessengersCli(argv: string[], io: IdentityCliIo = defaultIo): number {
  let parsed;
  try { parsed = parseArgs({ args: argv, allowPositionals: true, options: { all: { type: "boolean" }, "data-dir": { type: "string" } } }); } catch { parsed = null; }
  if (parsed?.positionals.join(" ") !== "sign-out" || !parsed.values.all) {
    io.error(`Usage:\n  ${cliCommand("messengers sign-out --all")}   (after a restore, with the server stopped)\nIt takes --data-dir DIR.`);
    return 2;
  }
  const refusal = startRefusal(io.env);
  if (refusal) {
    io.error(`This command did not run: ${refusal}`);
    return 1;
  }
  const dataDir = parsed.values["data-dir"] ? resolve(parsed.values["data-dir"]) : defaultDataDir(io.env), file = join(dataDir, MESSENGERS_DB_FILE);
  if (!existsSync(join(dataDir, "identity.db"))) {
    io.error(`There is no identity database in ${dataDir}. Nothing was changed.`);
    return 1;
  }
  let count = 0;
  if (existsSync(file)) {
    const identity = openIdentityDb(dataDir);
    try {
      count = signOut(file, (channels) => withTransaction(identity, () => {
        for (const id of channels) {
          const name = String(identity.prepare("SELECT name FROM messenger_channels WHERE id = ?").get(id)?.name ?? "");
          appendAudit(identity, { actor: "cli", event: "agents.messenger-signed-out", details: channelNamed({ id, name }) });
        }
      }));
    } catch (error) {
      io.error(`The channels in ${MESSENGERS_DB_FILE} could not be signed out (${error instanceof Error ? error.message : String(error)}). Their sessions were left as they were.`);
      return 1;
    } finally { identity.close(); }
  }
  io.log(`Signed out ${count} ${count === 1 ? "channel" : "channels"} paired by a code.${count ? " Each has to be connected again." : ""}`);
  return 0;
}
