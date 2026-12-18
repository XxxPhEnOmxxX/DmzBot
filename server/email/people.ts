// Server mode: each person's own mailboxes (2026-12-17-35), in people-connections/email/<person key>/, which the bot box
// never mounts and backups leave out. Security: the caller says whose turn or session it is; the mailbox store saved
// before, in the data folder itself, belongs to nobody and nothing here reads it.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { EMAIL_PEOPLE_DIR, PEOPLE_CONNECTIONS_DIR } from "../team-connections.ts";
import { userError } from "../user-errors.ts";
import { secretForms } from "../vault-store.ts";
import { createEmailService, maskForms, type EmailService, type EmailServiceDeps } from "./service.ts";
import { EMAIL_FILE, EmailStore, emailStoreChanges } from "./store.ts";
import type { EmailStatus } from "../../shared/email.ts";

const PERSON = /^p_[\w-]{22}$/u;

export interface PersonEmailDeps {
  dataDir: string;
  /** Whether this server may keep a person's password at all (personal-connections.ts). */
  available(): boolean;
  checking?(): boolean;
  active(person: string): boolean;
  /** Test seams of every person's service. */
  service?: Pick<EmailServiceDeps, "guard" | "discover" | "test">;
}

export function createPersonEmail(deps: PersonEmailDeps) {
  const refusal = () => (deps.available() ? null : userError(deps.checking?.() ? "serverError.connections.checking" : "serverError.connections.unavailable").error);
  const root = join(deps.dataDir, PEOPLE_CONNECTIONS_DIR, EMAIL_PEOPLE_DIR);
  /** Every person's passwords in the forms they might be written. Redaction asks on every piece of text of a turn, so
   * the list is made again only after a store was written or removed. */
  let held: { of: number; forms: string[] } | null = null;
  const forms = () => {
    if (held?.of === emailStoreChanges()) return held.forms;
    const of = emailStoreChanges();
    let people: string[] = [];
    try { people = readdirSync(root).filter((name) => PERSON.test(name)); } catch {}
    held = { of, forms: people.flatMap((person) => new EmailStore(join(root, person)).secretValues()).flatMap(secretForms) };
    return held.forms;
  };
  return {
    /** What a person's screen is told: their own mailboxes, and to `manages` that one saved before is still there.
     * Security: its existence only, never an address. */
    status(service: EmailService, manages: boolean): EmailStatus {
      const status = service.status();
      return {
        ...status, own: true,
        ...(status.state === "unavailable" ? { reasonKey: deps.checking?.() ? "serverError.connections.checking" as const : "serverError.connections.unavailable" as const } : {}),
        ...(manages && existsSync(join(deps.dataDir, EMAIL_FILE)) ? { legacy: true as const } : {}),
      };
    },
    /** Every person's saved passwords masked, for whatever a bot or a transcript can read. */
    scrub: (text: string): string => maskForms(text, forms()),
    /** Made anew for each use, so nothing of a mailbox removed meanwhile is held on to. */
    of(person: string): EmailService {
      if (!PERSON.test(person)) throw new Error("not a person");
      return createEmailService({
        ...deps.service,
        dataDir: join(root, person),
        refusal: refusal(),
        mayKeep: () => deps.available() && deps.active(person),
      });
    },
  };
}

export type PersonEmail = ReturnType<typeof createPersonEmail>;

/** What a move of the install's connections carries and takes. Security: none on a server of several people, where no
 * mailbox is the install's (server/cloud-connections-host.ts). */
export const movableMailboxes = (service: EmailService, people: PersonEmail | null) =>
  (people ? undefined : { accounts: () => service.store.list(), adopt: (accounts: unknown[]) => service.adopt(accounts) });
