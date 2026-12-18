// `dmzbot owner create | recover`, `dmzbot identity audit verify` and `dmzbot identity sessions revoke --all`, run on the
// server itself (docker exec). They write to identity.db while the server runs, and a link they make is printed here and
// nowhere else.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { cliCommand } from "../cli-invocation.ts";
import { defaultDataDir } from "../data-dir.ts";
import { appendAudit, verifyAudit } from "./audit.ts";
import { openIdentityDb, withTransaction } from "./db.ts";
import { issueLink, linkUrl } from "./links.ts";
import { findOwner, normalizeEmail, setPendingOwner } from "./people.ts";
import { readServerMode, serverModeRefusal } from "./server-mode.ts";
import { endPersonSessions } from "./sessions.ts";

export interface IdentityCliIo {
  env: NodeJS.ProcessEnv;
  log(line: string): void;
  error(line: string): void;
}

const HOUR_MS = 3_600_000;
const defaultIo: IdentityCliIo = { env: process.env, log: (line) => console.log(line), error: (line) => console.error(line) };

export function runIdentityCli(argv: string[], io: IdentityCliIo = defaultIo): number {
  const usage = (): number => {
    io.error(`Usage:\n  ${cliCommand("owner create --email ADDRESS")}\n  ${cliCommand("owner recover")}\n  ${cliCommand("identity audit verify")}\n  ${cliCommand("identity sessions revoke --all")}\nEach takes --data-dir DIR.`);
    return 2;
  };
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { email: { type: "string" }, all: { type: "boolean" }, "data-dir": { type: "string" } } });
  } catch {
    return usage();
  }
  const command = parsed.positionals.join(" ");
  if (!["owner create", "owner recover", "identity audit verify", "identity sessions revoke"].includes(command)) return usage();
  const email = command === "owner create" ? normalizeEmail(parsed.values.email ?? "") : null;
  if (command === "owner create" ? !email : parsed.values.email !== undefined) return usage();
  if ((command === "identity sessions revoke") !== (parsed.values.all === true)) return usage();

  if (!readServerMode(io.env)) {
    io.error("This command belongs to a server running with DMZ_MODE=server. Set it here as the server has it, and run again.");
    return 1;
  }
  const refusal = serverModeRefusal(io.env);
  if (refusal) {
    io.error(`This command did not run: ${refusal}`);
    return 1;
  }
  const dataDir = parsed.values["data-dir"] ? resolve(parsed.values["data-dir"]) : defaultDataDir(io.env);
  // Only `owner create` may make the database: the others have nothing to read in a new one.
  if (command !== "owner create" && !existsSync(join(dataDir, "identity.db"))) {
    io.error(`There is no identity database in ${dataDir}. Start the server, or run: ${cliCommand("owner create --email ADDRESS")}`);
    return 1;
  }
  const publicUrl = io.env.DMZ_PUBLIC_URL!.trim();

  const db = openIdentityDb(dataDir);
  try {
    if (command === "identity audit verify") {
      const check = verifyAudit(db);
      if (!check.ok) {
        io.error(`The audit chain is broken at line ${check.seq}: ${check.reason}.`);
        return 1;
      }
      io.log(`The audit chain is whole: ${check.rows} lines.`);
      return 0;
    }
    if (command === "identity sessions revoke") {
      const ended = withTransaction(db, () => {
        const people = db.prepare("SELECT DISTINCT person_id AS id FROM sessions WHERE ended_at IS NULL ORDER BY person_id").all() as { id: string }[];
        let sessions = 0;
        for (const person of people) {
          sessions += endPersonSessions(db, person.id, "session_revoked");
          appendAudit(db, { actor: "cli", event: "sessions.ended", target: person.id });
        }
        return { sessions, people: people.length };
      });
      io.log(`Ended ${ended.sessions} sessions of ${ended.people} people. Everyone signs in again.`);
      return 0;
    }
    const link = withTransaction(db, () => {
      const owner = findOwner(db);
      if (command === "owner recover") {
        if (owner?.state !== "active") return null;
        const { token } = issueLink(db, { kind: "reset", personId: owner.id, createdBy: "cli", ttlMs: HOUR_MS });
        appendAudit(db, { actor: "cli", event: "owner.recover-link", target: owner.id });
        return linkUrl(publicUrl, "reset", token);
      }
      if (owner && owner.state !== "invited") return null;
      const pending = setPendingOwner(db, email!);
      // What an earlier, now dead, link saved is typed again.
      for (const table of ["passwords", "challenges"]) db.prepare(`DELETE FROM ${table} WHERE person_id = ?`).run(pending.id);
      const { token } = issueLink(db, { kind: "setup", personId: pending.id, createdBy: "cli" });
      appendAudit(db, { actor: "cli", event: "owner.setup-link", target: pending.id });
      return linkUrl(publicUrl, "setup", token);
    });
    if (!link) {
      io.error(command === "owner recover"
        ? `There is no owner to recover yet. Run: ${cliCommand("owner create --email ADDRESS")}`
        : `This server already has an owner. To get back in as the owner, run: ${cliCommand("owner recover")}`);
      return 1;
    }
    io.log("Open this link in a browser. It works once, for one hour, and is shown only here:");
    io.log(link);
    return 0;
  } finally {
    db.close();
  }
}
