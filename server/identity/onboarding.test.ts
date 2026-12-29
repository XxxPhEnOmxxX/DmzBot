// Who gets an invitation link: the invited person by mail, and the administrator only when that mail did not go out.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createMailQueue, type MailQueue } from "./mail.ts";
import { createOnboarding } from "./onboarding.ts";
import type { Person } from "./people.ts";
import { activePerson, arrivalsOf, identityContext, manualClock, recordingMail, temporaryIdentity } from "./test-fixtures.ts";

let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
let admin: Person;
const client = { origin: "203.0.113.7" };
const clock = manualClock();

beforeEach(() => {
  ({ db, close } = temporaryIdentity());
  activePerson(db, "owner@example.test", "owner");
  admin = activePerson(db, "admin@example.test", "admin");
});
afterEach(() => close());

const service = (mail: MailQueue) => createOnboarding(identityContext(db, mail, clock.now), {}, arrivalsOf(db));
const invite = (mail: MailQueue) => service(mail).invite(admin.id, { email: "a@example.test", profileId: "member" }, client);
const link = expect.stringContaining("/convite#");

describe("invitations", () => {
  it("answer without the link once the mail is sent, on inviting and on sending again", async () => {
    const mail = recordingMail();
    const made = await invite(mail);
    expect(made).toEqual({ status: "done", id: expect.any(String) });
    expect(await service(mail).resendInvite(admin.id, (made as { id: string }).id, client)).toEqual({ status: "done", id: (made as { id: string }).id });
    expect(mail.sent.map((sent) => sent.text.includes("/convite#"))).toEqual([true, true]);
  });

  it("hand the administrator the link when the mail could not be sent", async () => {
    const mail = recordingMail();
    mail.sendAwaited = async () => false;
    const made = await invite(mail);
    expect(made).toEqual({ status: "done", id: expect.any(String), link });
    expect(await service(mail).resendInvite(admin.id, (made as { id: string }).id, client)).toEqual({ status: "done", id: (made as { id: string }).id, link });
  });

  it("hand over the link on a server with no mail server configured", async () => {
    const mail = createMailQueue({ mailer: async () => null, now: clock.now, log: () => undefined });
    expect(await invite(mail)).toEqual({ status: "done", id: expect.any(String), link });
  });
});
