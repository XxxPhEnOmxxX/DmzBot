// The first start in server mode brings over who local mode knew, as invited accounts with no invitation sent. It runs
// once, only adds, and never writes to the files it reads. Sessions are counted, not imported: they name nobody and
// were never verified.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { signInFromEnv, splitEmails } from "../sign-in-env.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { createPerson, findPerson, normalizeEmail } from "./people.ts";

const DONE = "imported_at";
const teamSchema = z.object({ people: z.array(z.object({ email: z.string(), role: z.enum(["owner", "admin", "member"]), leftAt: z.number().optional() })) });
const sessionsSchema = z.object({ sessions: z.array(z.unknown()) });

export interface ImportSources {
  dataDir: string;
  /** `signIn` from config.json; DMZ_SIGNIN_EMAILS and DMZ_SIGNIN_MEMBER_EMAILS win over it, list by list, as they do while the server runs. */
  signIn: { admins?: string[]; members?: string[] } | undefined;
  env: NodeJS.ProcessEnv;
}

/** False when an earlier start already did it. */
export function importExistingPeople(db: DatabaseSync, sources: ImportSources, now: number = Date.now()): boolean {
  return withTransaction(db, () => {
    if (db.prepare("SELECT 1 FROM settings WHERE key = ?").get(DONE)) return false;
    const counts = { people: 0, domains: 0, invalid: 0, left: 0, sessions: 0, unreadable: 0 };
    const found = new Map<string, "admin" | "member">();
    const add = (raw: string, role: "admin" | "member") => {
      if (/^[@＠]/.test(raw)) counts.domains += 1;
      else {
        const email = normalizeEmail(raw);
        if (!email) counts.invalid += 1;
        else if (role === "admin" || !found.has(email)) found.set(email, role);
      }
    };
    const read = <T>(name: string, schema: z.ZodType<T>): T | null => {
      let text: string;
      try {
        text = readFileSync(join(sources.dataDir, name), "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") counts.unreadable += 1;
        return null;
      }
      try {
        return schema.parse(JSON.parse(text));
      } catch {
        counts.unreadable += 1;
        return null;
      }
    };

    const fromEnv = signInFromEnv(sources.env);
    for (const [list, role] of [["admins", "admin"], ["members", "member"]] as const) {
      for (const entry of (fromEnv[list] ?? sources.signIn?.[list] ?? []).flatMap(splitEmails)) add(entry, role);
    }
    for (const person of read("team-people.json", teamSchema)?.people ?? []) {
      // The owner of server mode comes only from `dmzbot owner create`.
      if (person.leftAt !== undefined) counts.left += 1;
      else add(person.email.trim().toLowerCase(), person.role === "member" ? "member" : "admin");
    }
    counts.sessions = read("sessions.json", sessionsSchema)?.sessions.length ?? 0;

    for (const [email, role] of found) {
      if (findPerson(db, email)) continue;
      // The factory profiles carry the ids of the old roles.
      createPerson(db, { email, profileId: role, state: "invited" }, "system", now);
      counts.people += 1;
    }
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(DONE, String(now));
    appendAudit(db, { actor: "system", event: "identity.imported", details: counts }, now);
    return true;
  });
}
