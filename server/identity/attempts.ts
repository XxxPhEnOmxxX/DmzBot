// What every try at a password, code or link shares: the limits, the audit line, one try per account at a time, and the
// mail that answers.
import type { DatabaseSync } from "node:sqlite";

import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { ipPrefix } from "./devices.ts";
import { issueLink, linkUrl } from "./links.ts";
import { renderMail, type MailKind, type MailValues } from "./mail-templates.ts";
import type { MailQueue } from "./mail.ts";
import type { Person } from "./people.ts";
import { checkThrottle, recordFailure } from "./throttle.ts";

export interface IdentityContext {
  db: DatabaseSync;
  mail: MailQueue;
  serverName: () => string;
  /** DMZ_PUBLIC_URL, which the mailed links open. */
  publicUrl: string;
  now?: () => number;
}

export interface Client {
  /** From `clientAddress`. */
  origin: string;
  userAgent?: string;
  /** The __Host-dmz_device cookie, when the browser has one. */
  deviceToken?: string;
}

export type Throttled = { status: "throttled"; retryAfterSeconds: number };
export type Busy = { status: "busy"; retryAfterSeconds: number };

/** One try per account at a time; with this many already in, the next is refused at once. */
const MAX_PER_ACCOUNT = 5;
const queues = new Map<string, { tail: Promise<unknown>; size: number }>();

/** Runs `work` when the account's earlier tries are done, or answers null when too many are waiting. */
export async function inTurn<T>(account: string, work: () => Promise<T>): Promise<T | null> {
  const queue = queues.get(account) ?? { tail: Promise.resolve(), size: 0 };
  if (queue.size >= MAX_PER_ACCOUNT) return null;
  queue.size += 1;
  queues.set(account, queue);
  const run = queue.tail.then(work);
  queue.tail = run.catch(() => undefined);
  try {
    return await run;
  } finally {
    queue.size -= 1;
    if (queue.size === 0) queues.delete(account);
  }
}

export function createAttempts(context: IdentityContext) {
  const { db, serverName, publicUrl } = context;
  const now = context.now ?? Date.now;

  /** Not awaited: the answer must take as long whether a message goes out or not. `to` is for an address the account
   * does not have (yet, or any more). */
  const send = (kind: MailKind, person: Person, values: Omit<MailValues, "name" | "serverName">, expiresAt?: number, to = person.email) => {
    const message = renderMail(kind, person.language, { name: person.name, serverName: serverName(), ...values });
    void context.mail.send({ kind, to, ...message, ...(expiresAt ? { expiresAt } : {}) });
  };

  const originThrottle = (client: Client): Throttled | null => {
    const answer = checkThrottle(db, { origin: client.origin }, now());
    return answer.allowed ? null : { status: "throttled", retryAfterSeconds: Math.ceil(answer.retryAfterMs / 1000) };
  };

  /** One audit line about a try, with where it came from and never what was typed. */
  const audit = (event: string, personId: string | undefined, client: Client, actor = "system") =>
    appendAudit(db, { actor, event, target: personId, ipPrefix: ipPrefix(client.origin) ?? undefined }, now());

  /** Counts and audits a wrong password or code. The failure that locks a real account mails its way back in, by the
   * function returned, which runs once the transaction is in. */
  const failed = (event: string, account: string, person: Person | null, client: Client): (() => void) =>
    withTransaction(db, () => {
      const { accountLocked } = recordFailure(db, { account, origin: client.origin }, now());
      audit(event, person?.id, client);
      if (!accountLocked || person?.state !== "active") return () => undefined;
      audit("account.locked", person.id, client);
      const link = issueLink(db, { kind: "unlock", personId: person.id, createdBy: "system" }, now());
      return () => send("locked", person, { link: linkUrl(publicUrl, "unlock", link.token) }, link.expiresAt);
    });

  return { db, now, publicUrl, serverName, send, originThrottle, audit, failed };
}
