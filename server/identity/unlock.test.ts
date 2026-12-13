import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "./password.ts";
import { changePerson, type Person } from "./people.ts";
import { activePerson, identityContext, mailedToken, manualClock, recordingMail, temporaryIdentity } from "./test-fixtures.ts";
import { createSignIn } from "./sign-in.ts";
import { adminUnlock, createUnlock } from "./unlock.ts";

const PASSWORD = "synthetic horse battery staple";
let hash: string;
let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
let clock: ReturnType<typeof manualClock>;
let mail: ReturnType<typeof recordingMail>;
let admin: Person;
let member: Person;
const client = { origin: "203.0.113.7", deviceToken: "browser-token-for-the-test" };
const context = () => identityContext(db, mail, clock.now);

beforeAll(async () => { hash = await hashPassword(PASSWORD); });
beforeEach(() => {
  ({ db, close } = temporaryIdentity());
  clock = manualClock();
  mail = recordingMail();
  activePerson(db, "owner@example.test", "owner", hash);
  admin = activePerson(db, "admin@example.test", "admin", hash);
  member = activePerson(db, "member@example.test", "member", hash);
});
afterEach(() => close());

const lock = async () => {
  const signIn = createSignIn(context());
  for (let i = 0; i < 10; i += 1) {
    clock.advance(70_000);
    await signIn.signIn({ email: member.email, password: "wrong password here" }, client);
  }
  return signIn;
};

describe("unlocking an account", () => {
  it("works once with the mailed link and leaves the password as it was", async () => {
    const signIn = await lock();
    expect((await signIn.signIn({ email: member.email, password: PASSWORD }, client)).status).toBe("refused");
    const service = createUnlock(context());
    const token = mailedToken(mail, "desbloquear");
    expect(service.unlock({ token }, client)).toEqual({ status: "done" });
    expect(service.unlock({ token }, client)).toEqual({ status: "refused" });
    expect((await signIn.signIn({ email: member.email, password: PASSWORD }, client)).status).toBe("done");
  }, 60_000);

  it("is also an admin's to do", async () => {
    const signIn = await lock();
    expect(adminUnlock(db, admin.id, member.id, client, clock.now())).toBe("done");
    expect(db.prepare("SELECT ip_prefix FROM audit WHERE event = 'account.unlocked'").get()!.ip_prefix).toBe("203.0.113.0/24");
    expect((await signIn.signIn({ email: member.email, password: PASSWORD }, client)).status).toBe("done");
  }, 60_000);

  it("does nothing for a person disabled after the link was sent", async () => {
    await lock();
    const token = mailedToken(mail, "desbloquear");
    changePerson(db, "cli", member.id, { state: "disabled" }, clock.now());
    expect(createUnlock(context()).unlock({ token }, client)).toEqual({ status: "refused" });
  }, 60_000);
});
