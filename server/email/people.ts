// Server mode: each person's own mailboxes (2026-12-17-35), in people-connections/email/<person key>/, which the bot box
// never mounts and backups leave out. Security: the caller says whose turn or session it is; the mailbox store saved
// before, in the data folder itself, belongs to nobody and nothing here reads it.
import { join } from "node:path";

import { PEOPLE_CONNECTIONS_DIR } from "../team-connections.ts";
import { userError } from "../user-errors.ts";
import { createEmailService, type EmailService, type EmailServiceDeps } from "./service.ts";

export const EMAIL_PEOPLE_DIR = "email";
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
  return {
    /** Made anew for each use, so nothing of a mailbox removed meanwhile is held on to. */
    of(person: string): EmailService {
      if (!PERSON.test(person)) throw new Error("not a person");
      return createEmailService({
        ...deps.service,
        dataDir: join(deps.dataDir, PEOPLE_CONNECTIONS_DIR, EMAIL_PEOPLE_DIR, person),
        refusal: refusal(),
        mayKeep: () => deps.available() && deps.active(person),
      });
    },
  };
}

export type PersonEmail = ReturnType<typeof createPersonEmail>;
