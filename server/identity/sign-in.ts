// Entering with a password, then a code where one is required. An unknown address, a wrong password, a disabled account
// and a locked one get the same answer after the same work (Q23).

import { createAttempts, inTurn, UNSENT, type Busy, type Client, type IdentityContext, type Throttled, type Unsent } from "./attempts.ts";
import { createChallenge, resendChallenge, verifyChallenge } from "./challenges.ts";
import { withTransaction } from "./db.ts";
import { deviceHash, deviceToken, rememberDevice } from "./devices.ts";
import { maskEmail } from "./mail.ts";
import { mfaRequirement } from "./mfa-policy.ts";
import { PasswordQueueFull, unmatchableHash, verifyPassword } from "./password.ts";
import { findPerson, getPerson, normalizeEmail, setLanguage, type Person } from "./people.ts";
import { createSession, type NewSession } from "./sessions.ts";
import { checkThrottle, recordSuccess } from "./throttle.ts";

export type { Client, IdentityContext } from "./attempts.ts";

type Done = { status: "done"; session: NewSession; deviceToken: string };
export type SignInResult =
  | Done
  | Throttled
  | { status: "code"; challengeId: string; email: string; deviceToken: string }
  | Busy
  | Unsent
  | { status: "refused" };
export type CodeResult = Done | Throttled | { status: "refused" | "expired" };
export type ResendResult = Throttled | Unsent | { status: "wait"; retryAfterSeconds: number } | { status: "sent" | "limit" | "expired" };

export function createSignIn(context: IdentityContext) {
  const { db, now, publicUrl, send, sendCode, originThrottle, audit, failed } = createAttempts(context);
  const dummy = unmatchableHash();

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
    const challenge = createChallenge(db, { personId: entering.id, purpose: "sign-in", deviceHash: deviceHash(token) }, now());
    if (!await sendCode(entering, challenge.code, challenge.expiresAt)) {
      withTransaction(db, () => {
        db.prepare("DELETE FROM challenges WHERE id = ?").run(challenge.id);
        audit("code.failed", entering.id, client);
      });
      return UNSENT;
    }
    withTransaction(db, () => audit("code.sent", entering.id, client));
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

    async resend(challengeId: string, client: Client): Promise<ResendResult> {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      if (!client.deviceToken) return { status: "expired" };
      const hash = deviceHash(client.deviceToken);
      const answer = resendChallenge(db, challengeId, hash, now());
      if (answer.status === "wait") return { status: "wait", retryAfterSeconds: Math.ceil(answer.retryAfterMs / 1000) };
      if (answer.status === "limit") return { status: "limit" };
      const person = answer.status === "sent" ? getPerson(db, answer.personId) : null;
      if (answer.status !== "sent" || person?.state !== "active") return { status: "expired" };
      if (!await sendCode(person, answer.code, answer.expiresAt)) {
        answer.undo();
        withTransaction(db, () => audit("code.failed", person.id, client));
        return UNSENT;
      }
      withTransaction(db, () => audit("code.resent", person.id, client));
      return { status: "sent" };
    },
  };
}
