// Entering with a password, then a code where one is required. An unknown address, a wrong password, a disabled account
// and a locked one get the same answer after the same work (Q23).
import type { DatabaseSync } from "node:sqlite";

import { appendAudit } from "./audit.ts";
import { createChallenge, resendChallenge, verifyChallenge } from "./challenges.ts";
import { withTransaction } from "./db.ts";
import { deviceHash, deviceToken, ipPrefix, rememberDevice } from "./devices.ts";
import { issueLink, linkUrl } from "./links.ts";
import { renderMail, type MailKind, type MailValues } from "./mail-templates.ts";
import { maskEmail, type MailQueue } from "./mail.ts";
import { mfaRequirement } from "./mfa-policy.ts";
import { PasswordQueueFull, unmatchableHash, verifyPassword } from "./password.ts";
import { findPerson, getPerson, normalizeEmail, setLanguage, type Person } from "./people.ts";
import { createSession, type NewSession } from "./sessions.ts";
import { checkThrottle, recordFailure, recordSuccess } from "./throttle.ts";

export interface SignInContext {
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

type Done = { status: "done"; session: NewSession; deviceToken: string };
type Throttled = { status: "throttled"; retryAfterSeconds: number };
export type SignInResult =
  | Done
  | Throttled
  | { status: "code"; challengeId: string; email: string; deviceToken: string }
  | { status: "busy"; retryAfterSeconds: number }
  | { status: "refused" };
export type CodeResult = Done | Throttled | { status: "refused" | "expired" };
export type ResendResult = Throttled | { status: "wait"; retryAfterSeconds: number } | { status: "sent" | "limit" | "expired" };

/** One try per account at a time; with this many already in, the next is refused at once. */
const MAX_PER_ACCOUNT = 5;

function accountTurns() {
  const queues = new Map<string, { tail: Promise<unknown>; size: number }>();
  return async <T>(key: string, work: () => Promise<T>): Promise<T | null> => {
    const queue = queues.get(key) ?? { tail: Promise.resolve(), size: 0 };
    if (queue.size >= MAX_PER_ACCOUNT) return null;
    queue.size += 1;
    queues.set(key, queue);
    const run = queue.tail.then(work);
    queue.tail = run.catch(() => undefined);
    try {
      return await run;
    } finally {
      queue.size -= 1;
      if (queue.size === 0) queues.delete(key);
    }
  };
}

export function createSignIn(context: SignInContext) {
  const { db, serverName, publicUrl } = context;
  const now = context.now ?? Date.now;
  const inTurn = accountTurns();
  const dummy = unmatchableHash();

  /** Not awaited: the answer must take as long whether a message goes out or not. */
  const send = (kind: MailKind, person: Person, values: Omit<MailValues, "name" | "serverName">, expiresAt?: number) => {
    const message = renderMail(kind, person.language, { name: person.name, serverName: serverName(), ...values });
    void context.mail.send({ kind, to: person.email, ...message, ...(expiresAt ? { expiresAt } : {}) });
  };

  const originThrottle = (client: Client): Throttled | null => {
    const answer = checkThrottle(db, { origin: client.origin }, now());
    return answer.allowed ? null : { status: "throttled", retryAfterSeconds: Math.ceil(answer.retryAfterMs / 1000) };
  };

  /** One audit line about a try, with where it came from and never what was typed. */
  const audit = (event: string, personId: string | undefined, client: Client) =>
    appendAudit(db, { actor: "system", event, target: personId, ipPrefix: ipPrefix(client.origin) ?? undefined }, now());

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

  const open = (person: Person, client: Client, token: string, verified: boolean): Done => {
    const at = now();
    recordSuccess(db, { account: person.email, origin: client.origin });
    const device = rememberDevice(db, { personId: person.id, token, userAgent: client.userAgent, origin: client.origin }, at);
    const session = createSession(db, { person, deviceId: device.id, verified, ipPrefix: device.ipPrefix }, at);
    if (device.isNew) {
      send("new-device", person, {
        browser: device.label, place: device.ipPrefix ?? "",
        at: `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`, link: `${publicUrl.replace(/\/+$/, "")}/redefinir`,
      });
    }
    return { status: "done", session, deviceToken: token };
  };

  async function password(email: string, input: { password: string; language?: string }, client: Client): Promise<SignInResult> {
    // Asked only now, with the turn: tries in parallel must see the failures before them.
    const allowed = checkThrottle(db, { account: email, origin: client.origin }, now()).allowed;
    const person = findPerson(db, email);
    const stored = person?.state === "active"
      ? db.prepare("SELECT hash FROM passwords WHERE person_id = ?").get(person.id)?.hash as string | undefined
      : undefined;
    let matches: boolean;
    try {
      matches = await verifyPassword(input.password, stored ?? dummy);
    } catch (error) {
      if (error instanceof PasswordQueueFull) return { status: "busy", retryAfterSeconds: error.retryAfterSeconds };
      throw error;
    }
    if (!allowed) return { status: "refused" };
    // Read again: the account may have changed while its password was being checked.
    const current = person ? getPerson(db, person.id) : null;
    if (!matches || !stored || current?.state !== "active") {
      failed("signin.refused", email, current, client)();
      return { status: "refused" };
    }
    if (input.language) setLanguage(db, current.id, input.language);
    const entering = { ...current, language: input.language ?? current.language };
    const token = deviceToken(client.deviceToken);
    if (!mfaRequirement(db, entering).required) return open(entering, client, token, false);
    const challenge = withTransaction(db, () => {
      audit("code.sent", entering.id, client);
      return createChallenge(db, { personId: entering.id, purpose: "sign-in", deviceHash: deviceHash(token) }, now());
    });
    send("code", entering, { code: challenge.code }, challenge.expiresAt);
    return { status: "code", challengeId: challenge.id, email: maskEmail(entering.email), deviceToken: token };
  }

  return {
    async signIn(input: { email: string; password: string; language?: string }, client: Client): Promise<SignInResult> {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const email = normalizeEmail(input.email) ?? input.email.trim().toLowerCase();
      return await inTurn(email, () => password(email, input, client)) ?? { status: "refused" };
    },

    code(input: { challengeId: string; code: string }, client: Client): CodeResult {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const token = client.deviceToken;
      if (!token) return { status: "expired" };
      const hash = deviceHash(token);
      const asked = db.prepare("SELECT person_id FROM challenges WHERE id = ? AND device_hash = ? AND purpose = 'sign-in'").get(input.challengeId, hash);
      const person = asked ? getPerson(db, String(asked.person_id)) : null;
      if (!person) return { status: "expired" };
      if (!checkThrottle(db, { account: person.email, origin: client.origin }, now()).allowed) return { status: "refused" };
      const { answer, after } = withTransaction(db, () => {
        const answer = verifyChallenge(db, { id: input.challengeId, code: input.code, deviceHash: hash, purpose: "sign-in" }, now());
        if (answer.status === "ok") audit("code.accepted", person.id, client);
        return { answer, after: answer.status === "wrong" ? failed("code.refused", person.email, person, client) : undefined };
      });
      after?.();
      if (answer.status === "gone") return { status: "expired" };
      if (answer.status === "wrong") return { status: "refused" };
      return person.state === "active" ? open(person, client, token, true) : { status: "expired" };
    },

    resend(challengeId: string, client: Client): ResendResult {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      if (!client.deviceToken) return { status: "expired" };
      const hash = deviceHash(client.deviceToken);
      const answer = withTransaction(db, () => {
        const answer = resendChallenge(db, challengeId, hash, now());
        if (answer.status === "sent") audit("code.resent", answer.personId, client);
        return answer;
      });
      if (answer.status === "wait") return { status: "wait", retryAfterSeconds: Math.ceil(answer.retryAfterMs / 1000) };
      if (answer.status === "limit") return { status: "limit" };
      const person = answer.status === "sent" ? getPerson(db, answer.personId) : null;
      if (answer.status !== "sent" || person?.state !== "active") return { status: "expired" };
      send("code", person, { code: answer.code }, answer.expiresAt);
      return { status: "sent" };
    },
  };
}
