import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "./password.ts";
import { activePerson, identityContext, mailedToken, manualClock, recordingMail, sessionOf, temporaryIdentity } from "./test-fixtures.ts";
import { issueLink } from "./links.ts";
import { findOwner, type Person } from "./people.ts";
import { createReauth, requireSensitive } from "./reauth.ts";
import { createRecovery } from "./recovery.ts";
import { createSignIn } from "./sign-in.ts";

const PASSWORD = "synthetic horse battery staple";
const NEW_PASSWORD = "another synthetic long passphrase";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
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

const ask = async (service: ReturnType<typeof createRecovery>, email: string) => {
  const answer = service.request({ email }, client);
  await service.idle();
  return answer;
};
const live = () => Number(db.prepare("SELECT count(*) AS n FROM sessions WHERE ended_at IS NULL").get()!.n);
const addToken = (person: Person) => db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, created_at, expires_at) VALUES ('t' || random(), ?, 'ci', 'h' || random(), 'dmzt_ab', 0, ?)")
  .run(person.id, clock.now() + HOUR);
const openTokens = () => Number(db.prepare("SELECT count(*) AS n FROM script_tokens WHERE revoked_at IS NULL").get()!.n);
const reset = (service: ReturnType<typeof createRecovery>, password = NEW_PASSWORD) =>
  service.complete({ token: mailedToken(mail, "redefinir"), password }, client);

describe("forgotten password", () => {
  it("answers every address alike, mails a link to a member and a notice without one to an owner or admin", async () => {
    const service = createRecovery(context());
    for (const email of ["member@example.test", "admin@example.test", "owner@example.test", "nobody@example.test"]) {
      expect(await ask(service, email)).toEqual({ status: "sent" });
    }
    expect(to("password-reset")).toEqual(["member@example.test"]);
    expect(to("admin-reset-notice")).toEqual(["admin@example.test", "owner@example.test"]);
    expect(mail.sent.filter((sent) => sent.kind === "admin-reset-notice").some((sent) => sent.text.includes("#"))).toBe(false);
    expect(db.prepare("SELECT count(*) AS n FROM links").get()!.n).toBe(1);
  });

  it("looks nothing up before it answers", () => {
    createRecovery(context()).request({ email: "member@example.test" }, client);
    expect(mail.sent).toEqual([]);
    expect(db.prepare("SELECT count(*) AS n FROM links").get()!.n).toBe(0);
  });

  it("sends an account at most three messages an hour", async () => {
    const service = createRecovery(context());
    for (let i = 0; i < 6; i += 1) await ask(service, "member@example.test");
    expect(to("password-reset")).toHaveLength(3);
    clock.advance(HOUR);
    await ask(service, "member@example.test");
    expect(to("password-reset")).toHaveLength(4);
  });

  it("ends sessions, tokens and codes, tells the admins and holds sensitive actions for 24 hours", async () => {
    const service = createRecovery(context());
    session(member);
    addToken(member);
    db.prepare("INSERT INTO challenges (id, person_id, purpose, code_hash, sent_at, created_at, expires_at) VALUES ('c', ?, 'sign-in', 'h', 0, 0, ?)").run(member.id, clock.now() + HOUR);
    await ask(service, "member@example.test");
    mail.sent.splice(0, mail.sent.length - 1);
    expect(await reset(service, "short")).toEqual({ status: "password", reason: "short" });
    expect(await reset(service)).toEqual({ status: "done" });
    expect([live(), openTokens()]).toEqual([0, 0]);
    expect(db.prepare("SELECT count(*) AS n FROM challenges").get()!.n).toBe(0);
    expect(to("reset-done")).toEqual(["owner@example.test", "admin@example.test"]);
    expect(to("password-changed")).toEqual(["member@example.test"]);
    expect(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'password.reset'").get()!.n).toBe(1);
    expect(await reset(service)).toEqual({ status: "refused" });

    const signIn = createSignIn(context());
    expect((await signIn.signIn({ email: member.email, password: PASSWORD }, client)).status).toBe("refused");
    clock.advance(MINUTE);
    const entered = await signIn.signIn({ email: member.email, password: NEW_PASSWORD }, client);
    if (entered.status !== "done") throw new Error(entered.status);
    const id = entered.session.id;
    await createReauth(context()).password(id, NEW_PASSWORD, client);
    expect(requireSensitive(db, id, "token.create", clock.now())).toMatchObject({ status: "blocked" });
    expect(requireSensitive(db, id, "password.change", clock.now())).toMatchObject({ status: "ok" });
    clock.advance(24 * HOUR);
    await createReauth(context()).password(sessionOf(db, member, clock.now()), NEW_PASSWORD, client);
    const later = String(db.prepare("SELECT id FROM sessions WHERE reauth_at = ?").get(clock.now())!.id);
    expect(requireSensitive(db, later, "token.create", clock.now())).toMatchObject({ status: "ok" });
  });

  it("refuses a member's e-mail link once they are an admin or disabled", async () => {
    const service = createRecovery(context());
    await ask(service, "member@example.test");
    const token = mailedToken(mail, "redefinir");
    db.prepare("UPDATE people SET profile_id = 'admin' WHERE id = ?").run(member.id);
    expect(await service.complete({ token, password: NEW_PASSWORD }, client)).toEqual({ status: "refused" });
    db.prepare("UPDATE people SET profile_id = 'member', state = 'disabled' WHERE id = ?").run(member.id);
    expect(await service.complete({ token, password: NEW_PASSWORD }, client)).toEqual({ status: "refused" });
  });

  it("hands the admin the link only when its mail could not be sent", async () => {
    const second = activePerson(db, "second@example.test", "admin", hash);
    expect(await createRecovery(context()).adminReset(admin.id, second.id, client)).toEqual({ status: "done" });
    expect(to("password-reset")).toEqual(["second@example.test"]);

    mail.sendAwaited = async () => false;
    const service = createRecovery(context());
    const made = await service.adminReset(admin.id, second.id, client);
    if (made.status !== "done") throw new Error(made.status);
    expect(made.link).toContain("https://dmz.example.test/redefinir#");
    expect(await service.complete({ token: made.link!.split("#")[1]!, password: NEW_PASSWORD }, client)).toEqual({ status: "done" });
    expect(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'password.reset-link'").get()!.n).toBe(2);
  });

  it("lets an admin mail a link for another admin, never for the owner", async () => {
    const service = createRecovery(context());
    const second = activePerson(db, "second@example.test", "admin", hash);
    const made = await service.adminReset(admin.id, second.id, client);
    if (made.status !== "done") throw new Error(made.status);
    expect(to("password-reset")).toEqual(["second@example.test"]);
    expect(await reset(service)).toEqual({ status: "done" });
    const owner = String(db.prepare("SELECT id FROM people WHERE role = 'owner'").get()!.id);
    expect(await service.adminReset(admin.id, owner, client)).toEqual({ status: "refused" });
    // Another admin only: an open session must not set its own password without knowing the current one.
    expect(await service.adminReset(admin.id, admin.id, client)).toEqual({ status: "refused" });
  });

  it("refuses an admin's link once its maker is disabled or no longer an admin", async () => {
    const service = createRecovery(context());
    const second = activePerson(db, "second@example.test", "admin", hash);
    const made = await service.adminReset(second.id, member.id, client);
    if (made.status !== "done") throw new Error(made.status);
    expect(db.prepare("SELECT ip_prefix FROM audit WHERE event = 'password.reset-link'").get()!.ip_prefix).toBe("203.0.113.0/24");
    const token = mailedToken(mail, "redefinir");
    const use = () => service.complete({ token, password: NEW_PASSWORD }, client);
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(second.id);
    expect(await use()).toEqual({ status: "refused" });
    db.prepare("UPDATE people SET state = 'active', profile_id = 'member' WHERE id = ?").run(second.id);
    expect(await use()).toEqual({ status: "refused" });
    db.prepare("UPDATE people SET profile_id = 'admin' WHERE id = ?").run(second.id);
    expect(await use()).toEqual({ status: "done" });
  });

  it("lets the owner use the command line's link, which ends their sessions and holds sensitive actions", async () => {
    const service = createRecovery(context());
    const owner = findOwner(db)!;
    const open = session(owner);
    const link = issueLink(db, { kind: "reset", personId: owner.id, createdBy: "cli", ttlMs: HOUR }, clock.now());
    expect(await service.complete({ token: link.token, password: NEW_PASSWORD }, client)).toEqual({ status: "done" });
    expect(db.prepare("SELECT ended_at FROM sessions WHERE id = ?").get(open)!.ended_at).not.toBeNull();
    expect(requireSensitive(db, session(owner), "token.create", clock.now())).toEqual({ status: "blocked", until: clock.now() + 24 * HOUR });
  });

  it("can require a new password at the next entry, which ends the person's sessions and script tokens", () => {
    const service = createRecovery(context());
    session(member);
    addToken(member);
    addToken(admin);
    expect(service.requirePasswordChange(admin.id, member.id, client)).toEqual({ status: "done" });
    expect(db.prepare("SELECT ip_prefix FROM audit WHERE event = 'password.change-required'").get()!.ip_prefix).toBe("203.0.113.0/24");
    expect(live()).toBe(0);
    expect(openTokens()).toBe(1);
    expect(db.prepare("SELECT revoked_at FROM script_tokens WHERE person_id = ?").get(member.id)!.revoked_at).toBe(clock.now());
    expect(db.prepare("SELECT must_change_password FROM people WHERE id = ?").get(member.id)!.must_change_password).toBe(1);
  });
});

describe("changing one's own password", () => {
  it("needs a reauthentication and the current one, ends the other sessions and drops codes and reset links", async () => {
    const service = createRecovery(context());
    const mine = session(member);
    const other = session(member);
    await ask(service, "member@example.test");
    const linkBefore = mailedToken(mail, "redefinir");
    const change = (currentPassword: string, newPassword = NEW_PASSWORD) => service.change(mine, { currentPassword, newPassword }, client);
    expect(await change(PASSWORD)).toEqual({ status: "reauth_required" });
    await createReauth(context()).password(mine, PASSWORD, client);
    expect(await change("wrong password here")).toEqual({ status: "refused" });
    clock.advance(MINUTE);
    db.prepare("UPDATE people SET must_change_password = 1 WHERE id = ?").run(member.id);
    expect(await change(PASSWORD)).toEqual({ status: "done" });
    const ended = (id: string) => db.prepare("SELECT ended_at FROM sessions WHERE id = ?").get(id)!.ended_at !== null;
    expect([ended(mine), ended(other)]).toEqual([false, true]);
    expect(db.prepare("SELECT must_change_password FROM people WHERE id = ?").get(member.id)!.must_change_password).toBe(0);
    expect(to("password-changed")).toEqual(["member@example.test"]);
    expect(await service.complete({ token: linkBefore, password: PASSWORD + " again" }, client)).toEqual({ status: "refused" });
  });
});
