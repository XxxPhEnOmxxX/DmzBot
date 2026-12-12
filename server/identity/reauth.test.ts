import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "./password.ts";
import { type Person } from "./people.ts";
import { activePerson, identityContext, manualClock, recordingMail, sessionOf, temporaryIdentity } from "./test-fixtures.ts";
import { createReauth, requireSensitive } from "./reauth.ts";

const PASSWORD = "synthetic horse battery staple";
const MINUTE = 60_000;
let hash: string;
let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
let clock: ReturnType<typeof manualClock>;
let mail: ReturnType<typeof recordingMail>;
let admin: Person;
let member: Person;
const client = { origin: "203.0.113.7", deviceToken: "browser-token-for-the-test" };
const context = () => identityContext(db, mail, clock.now);
const session = (person: Person) => sessionOf(db, person, clock.now());
const to = (kind: string) => mail.sent.filter((sent) => sent.kind === kind).map((sent) => sent.to);
const codeSent = () => /\b\d{6}\b/.exec(mail.sent.filter((sent) => sent.kind === "code").at(-1)!.text)![0];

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

const sensitive = (id: string, action: "token.create" | "password.change" = "token.create") => requireSensitive(db, id, action, clock.now());

describe("reauthentication", () => {
  it("is asked for a sensitive action, lasts 10 minutes and belongs to one session", async () => {
    const service = createReauth(context());
    const one = session(member);
    const other = session(member);
    expect(sensitive(one)).toEqual({ status: "reauth_required" });
    expect(await service.password(one, "wrong password here", client)).toEqual({ status: "refused" });
    expect(await service.password(one, PASSWORD, client)).toEqual({ status: "done", reauthUntil: clock.now() + 10 * MINUTE });
    expect(sensitive(one)).toEqual({ status: "ok", personId: member.id });
    expect(sensitive(other)).toEqual({ status: "reauth_required" });
    clock.advance(10 * MINUTE);
    expect(sensitive(one)).toEqual({ status: "reauth_required" });
    expect(sensitive("a-script-token-id")).toEqual({ status: "forbidden" });
  });

  it("asks a code where the person has verification, valid only in the session that asked", async () => {
    const service = createReauth(context());
    const one = session(admin);
    const other = session(admin);
    const asked = await service.password(one, PASSWORD, client);
    if (asked.status !== "code") throw new Error(asked.status);
    expect(sensitive(one)).toEqual({ status: "reauth_required" });
    expect(service.code(other, { challengeId: asked.challengeId, code: codeSent() }, client)).toEqual({ status: "expired" });
    expect(service.code(one, { challengeId: asked.challengeId, code: codeSent() }, client)).toMatchObject({ status: "done" });
    expect(sensitive(one)).toEqual({ status: "ok", personId: admin.id });
    expect(sensitive(other)).toEqual({ status: "reauth_required" });
  });

  it("counts wrong passwords and codes against the account like signing in does", async () => {
    const service = createReauth(context());
    const one = session(member);
    for (let i = 0; i < 10; i += 1) {
      clock.advance(70_000);
      await service.password(one, "wrong password here", client);
    }
    expect(to("locked")).toEqual(["member@example.test"]);
    expect(await service.password(one, PASSWORD, client)).toEqual({ status: "refused" });
  }, 60_000);
});
