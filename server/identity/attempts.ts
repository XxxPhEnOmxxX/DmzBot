// What every try at a password, code or link shares: the limits, the audit line, one try per account at a time, and the
// mail that answers.
import type { DatabaseSync } from "node:sqlite";

import type { AuditEventName } from "../../shared/identity/audit-events.ts";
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
  /** The language set on this server, for the mail of an account on automatic. */
  language?: () => string | undefined;
  /** DMZ_PUBLIC_URL, which the mailed links open. */
  publicUrl: string;
  now?: () => number;
  /** How long the answer waits for the first try of a mail someone is waiting on; 10 s. */
  codeWaitMs?: number;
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
/** A code that could not be sent. It says nothing about the mail server. */
export type Unsent = { status: "mail"; retryAfterSeconds: number };
export const UNSENT: Unsent = { status: "mail", retryAfterSeconds: 60 };
const CODE_WAIT_MS = 10_000;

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
  const { db, serverName, publicUrl, language } = context;
  const now = context.now ?? Date.now;

  /** Not awaited: the answer must take as long whether a message goes out or not. `to` is for an address the account
   * does not have (yet, or any more). */
  const send = (kind: MailKind, person: Person, values: Omit<MailValues, "name" | "serverName">, expiresAt?: number, to = person.email) => {
    const message = renderMail(kind, person.language || language?.(), { name: person.name, serverName: serverName(), ...values });
    void context.mail.send({ kind, to, ...message, ...(expiresAt ? { expiresAt } : {}) });
  };

  /** Waited for, as the person is looking at the screen. False when it could not be sent. */
  const sendWaited = (kind: MailKind, person: Person, values: Omit<MailValues, "name" | "serverName">, expiresAt: number): Promise<boolean> => {
    const message = renderMail(kind, person.language || language?.(), { name: person.name, serverName: serverName(), ...values });
    return context.mail.sendAwaited({ kind, to: person.email, ...message, expiresAt }, context.codeWaitMs ?? CODE_WAIT_MS);
  };
  const sendCode = (person: Person, code: string, expiresAt: number) => sendWaited("code", person, { code }, expiresAt);

  const originThrottle = (client: Client): Throttled | null => {
    const answer = checkThrottle(db, { origin: client.origin }, now());
    return answer.allowed ? null : { status: "throttled", retryAfterSeconds: Math.ceil(answer.retryAfterMs / 1000) };
  };

  /** One audit line about a try, with where it came from and never what was typed. */
  const audit = (event: AuditEventName, personId: string | undefined, client: Client, actor = "system") =>
    appendAudit(db, { actor, event, target: personId, ipPrefix: ipPrefix(client.origin) ?? undefined }, now());

  /** Counts and audits a wrong password or code. The failure that locks a real account mails its way back in, by the
   * function returned, which runs once the transaction is in. */
  const failed = (event: AuditEventName, account: string, person: Person | null, client: Client): (() => void) =>
    withTransaction(db, () => {
      const { accountLocked } = recordFailure(db, { account, origin: client.origin }, now());
      audit(event, person?.id, client);
      if (!accountLocked || person?.state !== "active") return () => undefined;
      audit("account.locked", person.id, client);
      const link = issueLink(db, { kind: "unlock", personId: person.id, createdBy: "system" }, now());
      return () => send("locked", person, { link: linkUrl(publicUrl, "unlock", link.token) }, link.expiresAt);
    });

  return { db, now, publicUrl, serverName, language, send, sendWaited, sendCode, originThrottle, audit, failed };
}
