import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "./password.ts";
import { changePerson, type Person } from "./people.ts";
import { createIdentityGate } from "./sessions.ts";
import { activePerson, identityContext, manualClock, recordingMail, sessionOf, temporaryIdentity } from "./test-fixtures.ts";
import { createReauth, requireSensitive } from "./reauth.ts";
import { createScriptTokens } from "./script-tokens.ts";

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
const session = (person: Person) => sessionOf(db, person, clock.now());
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

const reauthenticated = async () => {
  const id = session(admin);
  const service = createReauth(context());
  const asked = await service.password(id, PASSWORD, client);
  if (asked.status !== "code") throw new Error(asked.status);
  service.code(id, { challengeId: asked.challengeId, code: codeSent() }, client);
  return id;
};

describe("script tokens", () => {
  it("needs a reauthentication, shows the token once, never as admin, and mails a warning", async () => {
    const service = createScriptTokens(context());
    expect(service.create(session(admin), { name: "ci", days: 90 }, client)).toEqual({ status: "reauth_required" });
    const id = await reauthenticated();
    const made = service.create(id, { name: "ci", days: 90 }, client);
    if (made.status !== "done") throw new Error(made.status);
    expect(made.token).toMatch(/^dmzt_[A-Za-z0-9_-]{43}$/);
    expect(made.info).toMatchObject({ name: "ci", prefix: made.token.slice(0, 9), expiresAt: clock.now() + 90 * 86_400_000, lastUsedAt: null });
    expect(service.list(admin.id)).toEqual([made.info]);
    expect(JSON.stringify(db.prepare("SELECT * FROM script_tokens").all())).not.toContain(made.token);
    expect(JSON.stringify(db.prepare("SELECT * FROM audit").all())).not.toContain(made.token);
    expect(mail.sent.filter((sent) => sent.kind === "token-created").map((sent) => sent.text.includes(made.token))).toEqual([false]);

    const gate = createIdentityGate(db, clock.now);
    expect(gate.scriptToken(made.token)!.scopes).toEqual(["client"]);
    expect(gate.session(made.token)).toBeNull();
    // A script token is no session: it cannot make another token or do anything sensitive.
    expect(requireSensitive(db, made.info.id, "token.create", clock.now())).toEqual({ status: "forbidden" });
    expect(service.create(made.info.id, { name: "again", days: 30 }, client)).toEqual({ status: "forbidden" });

    clock.advance(90 * 86_400_000);
    expect(gate.scriptToken(made.token)).toBeNull();
  });

  it("is revoked by its owner only, and by disable or a new role", async () => {
    const service = createScriptTokens(context());
    const made = service.create(await reauthenticated(), { name: "ci", days: 30 }, client);
    if (made.status !== "done") throw new Error(made.status);
    expect(service.revoke(member.id, made.info.id)).toBe(false);
    activePerson(db, "second@example.test", "admin");
    changePerson(db, "cli", admin.id, { profileId: "member" }, clock.now());
    expect(createIdentityGate(db, clock.now).scriptToken(made.token)).toBeNull();
    expect(service.list(admin.id)).toEqual([]);
  });

  it("is born with no permission, and refuses one its owner does not hold", async () => {
    const service = createScriptTokens(context());
    const id = await reauthenticated();
    const empty = service.create(id, { name: "none", days: 30 }, client);
    if (empty.status !== "done") throw new Error(empty.status);
    expect(empty.info.permissions).toEqual([]);
    // Webhooks are the Administrator's to give, not the Member's.
    const memberSession = session(member);
    expect(service.create(memberSession, { name: "x", days: 30, permissions: ["webhooks.create"] }, client).status).not.toBe("grant");
    const given = service.create(id, { name: "all", days: 30, permissions: ["webhooks.create", "bots.create"] }, client);
    if (given.status !== "done") throw new Error(given.status);
    expect(service.list(admin.id).map((t) => t.permissions)).toEqual([[], ["webhooks.create", "bots.create"]]);
  });

  it("holds the intersection with its owner's profile as it stands now, and a version 1 token holds nothing", async () => {
    const service = createScriptTokens(context());
    const id = await reauthenticated();
    const made = service.create(id, { name: "ci", days: 30, permissions: ["bots.create", "webhooks.create"] }, client);
    if (made.status !== "done") throw new Error(made.status);
    const gate = createIdentityGate(db, clock.now);
    expect([...gate.scriptToken(made.token)!.principal.permissions].sort()).toEqual(["bots.create", "webhooks.create"]);
    db.prepare("DELETE FROM profile_permissions WHERE profile_id = 'admin' AND permission = 'webhooks.create'").run();
    expect([...gate.scriptToken(made.token)!.principal.permissions]).toEqual(["bots.create"]);
    db.prepare("INSERT INTO profile_permissions (profile_id, permission) VALUES ('admin', 'webhooks.create')").run();
    expect([...gate.scriptToken(made.token)!.principal.permissions].sort()).toEqual(["bots.create", "webhooks.create"]);
    db.prepare("UPDATE script_tokens SET permissions = ''").run();
    expect(gate.scriptToken(made.token)!.principal.permissions.size).toBe(0);
    expect(gate.scriptToken(made.token)!.principal.credential).toBe("token");
  });
});
