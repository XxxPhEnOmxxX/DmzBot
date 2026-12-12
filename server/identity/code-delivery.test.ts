// What the person at the sign-in screen learns about the code's message: the first try is waited for, a ceiling ends the
// wait, and a message that failed leaves no challenge behind and is not tried again.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createMailQueue, type Mailer } from "./mail.ts";
import { hashPassword } from "./password.ts";
import { createReauth } from "./reauth.ts";
import { createSignIn } from "./sign-in.ts";
import { activePerson, identityContext, manualClock, sessionOf, temporaryIdentity } from "./test-fixtures.ts";

const PASSWORD = "synthetic horse battery staple";
const CLIENT = { origin: "203.0.113.7" };
const FAILED = { status: "mail", retryAfterSeconds: 60 };

let hash: string;
let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
let clock: ReturnType<typeof manualClock>;
let behaviour: "send" | "fail" | "hang";
let tries: number;
let texts: string[];

beforeAll(async () => { hash = await hashPassword(PASSWORD); });
beforeEach(() => {
  ({ db, close } = temporaryIdentity());
  clock = manualClock();
  behaviour = "send";
  tries = 0;
  texts = [];
});
afterEach(() => close());

const mailer: Mailer = async () => ({
  from: "noreply@example.test", secrets: [],
  transport: {
    sendMail: async (message) => {
      tries += 1;
      if (behaviour === "fail") throw new Error("connection refused");
      if (behaviour === "hang") await new Promise(() => {});
      texts.push(message.text);
    },
  },
});
const context = () => ({
  ...identityContext(db, createMailQueue({ mailer, wait: async () => {}, log: () => {} }), clock.now),
  codeWaitMs: 50,
});
const challenges = () => Number(db.prepare("SELECT count(*) AS n FROM challenges").get()!.n);
const events = () => db.prepare("SELECT event FROM audit ORDER BY seq").all().map((row) => String(row.event));
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
const code = () => /\b\d{6}\b/.exec(texts.at(-1)!)![0];

describe("sending the code", () => {
  it("says it could not be sent, drops the challenge and tries that message no more", async () => {
    activePerson(db, "admin@example.test", "admin", hash);
    behaviour = "fail";
    expect(await createSignIn(context()).signIn({ email: "admin@example.test", password: PASSWORD }, CLIENT)).toEqual(FAILED);
    await settled();
    expect([tries, challenges()]).toEqual([1, 0]);
    expect(events()).toContain("code.failed");
    expect(events()).not.toContain("code.sent");
  });

  it("answers as usual when the first try outlasts the ceiling", async () => {
    activePerson(db, "admin@example.test", "admin", hash);
    behaviour = "hang";
    const result = await createSignIn(context()).signIn({ email: "admin@example.test", password: PASSWORD }, CLIENT);
    expect(result.status).toBe("code");
    expect(challenges()).toBe(1);
  });

  it("does not change what a wrong password or an unknown address get", async () => {
    activePerson(db, "admin@example.test", "admin", hash);
    behaviour = "fail";
    const service = createSignIn(context());
    expect(await service.signIn({ email: "admin@example.test", password: "wrong password here" }, CLIENT)).toEqual({ status: "refused" });
    expect(await service.signIn({ email: "nobody@example.test", password: PASSWORD }, CLIENT)).toEqual({ status: "refused" });
    expect(tries).toBe(0);
  });

  it("keeps the challenge and the code already delivered when a resend fails", async () => {
    activePerson(db, "admin@example.test", "admin", hash);
    const service = createSignIn(context());
    const first = await service.signIn({ email: "admin@example.test", password: PASSWORD }, CLIENT);
    if (first.status !== "code") throw new Error(first.status);
    const delivered = code();
    clock.advance(61_000);
    behaviour = "fail";
    const from = { ...CLIENT, deviceToken: first.deviceToken };
    expect(await service.resend(first.challengeId, from)).toEqual(FAILED);
    expect(service.code({ challengeId: first.challengeId, code: delivered }, from).status).toBe("done");
  });

  it("says the same to someone reauthenticating", async () => {
    const admin = activePerson(db, "admin@example.test", "admin", hash);
    behaviour = "fail";
    const session = sessionOf(db, admin, clock.now());
    expect(await createReauth(context()).password(session, PASSWORD, CLIENT)).toEqual(FAILED);
    expect(challenges()).toBe(0);
  });
});
