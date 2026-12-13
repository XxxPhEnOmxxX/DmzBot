import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "./password.ts";
import { type Person } from "./people.ts";
import { activePerson, identityContext, mailedToken, manualClock, recordingMail, sessionOf, temporaryIdentity } from "./test-fixtures.ts";
import { createEmailChange } from "./email-change.ts";
import { createReauth } from "./reauth.ts";

const PASSWORD = "synthetic horse battery staple";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
let hash: string;
let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
let clock: ReturnType<typeof manualClock>;
let mail: ReturnType<typeof recordingMail>;
let member: Person;
const client = { origin: "203.0.113.7", deviceToken: "browser-token-for-the-test" };
const context = () => identityContext(db, mail, clock.now);
const session = (person: Person) => sessionOf(db, person, clock.now());
const kinds = () => mail.sent.map((sent) => sent.kind);
const to = (kind: string) => mail.sent.filter((sent) => sent.kind === kind).map((sent) => sent.to);

beforeAll(async () => { hash = await hashPassword(PASSWORD); });
beforeEach(() => {
  ({ db, close } = temporaryIdentity());
  clock = manualClock();
  mail = recordingMail();
  activePerson(db, "owner@example.test", "owner", hash);
  activePerson(db, "admin@example.test", "admin", hash);
  member = activePerson(db, "member@example.test", "member", hash);
});
afterEach(() => close());

const emailOf = () => String(db.prepare("SELECT email FROM people WHERE id = ?").get(member.id)!.email);
const reauthenticated = async () => {
  const id = session(member);
  await createReauth(context()).password(id, PASSWORD, client);
  return id;
};

describe("changing an e-mail address", () => {
  it("needs a reauthentication, holds until the new address confirms, then tells the old one", async () => {
    const service = createEmailChange(context());
    expect(service.request(session(member), { email: "new@example.test" }, client)).toEqual({ status: "reauth_required" });
    const id = await reauthenticated();
    expect(service.request(id, { email: " New@Example.test " }, client)).toEqual({ status: "done" });
    expect(emailOf()).toBe("member@example.test");
    expect(to("email-confirm")).toEqual(["new@example.test"]);
    const token = mailedToken(mail, "confirmar");
    expect(service.confirm({ token }, client)).toEqual({ status: "done" });
    expect(emailOf()).toBe("new@example.test");
    expect(to("email-changed")).toEqual(["member@example.test"]);
    expect(service.confirm({ token }, client)).toEqual({ status: "refused" });
    expect(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'email.changed'").get()!.n).toBe(1);
    expect(db.prepare("SELECT count(*) AS n FROM sessions WHERE reauth_at IS NULL").get()!.n).toBe(1);
  });

  it("answers alike for an address that is taken, and refuses one taken before the confirmation", async () => {
    const service = createEmailChange(context());
    const id = await reauthenticated();
    expect(service.request(id, { email: "admin@example.test" }, client)).toEqual({ status: "done" });
    expect(kinds()).toEqual([]);
    expect(service.request(id, { email: "not an address" }, client)).toEqual({ status: "email" });
    service.request(id, { email: "new@example.test" }, client);
    activePerson(db, "new@example.test", "member");
    expect(service.confirm({ token: mailedToken(mail, "confirmar") }, client)).toEqual({ status: "refused" });
    expect(emailOf()).toBe("member@example.test");
  });

  it("takes three requests an hour per account, counted before the address is looked at", async () => {
    const service = createEmailChange(context());
    const id = await reauthenticated();
    const ask = (email: string) => service.request(id, { email }, client).status;
    expect([ask("admin@example.test"), ask("new@example.test"), ask("owner@example.test")]).toEqual(["done", "done", "done"]);
    expect([ask("other@example.test"), ask("admin@example.test")]).toEqual(["limit", "limit"]);
    expect(to("email-confirm")).toEqual(["new@example.test"]);
    expect(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'email.change-requested'").get()!.n).toBe(3);
    clock.advance(HOUR);
    await createReauth(context()).password(id, PASSWORD, client);
    expect(ask("other@example.test")).toBe("done");
  });

  it("expires in 30 minutes", async () => {
    const service = createEmailChange(context());
    service.request(await reauthenticated(), { email: "new@example.test" }, client);
    clock.advance(30 * MINUTE);
    expect(service.confirm({ token: mailedToken(mail, "confirmar") }, client)).toEqual({ status: "refused" });
  });
});
