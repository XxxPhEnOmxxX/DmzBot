// What whoever invites asks for the person before they come in (2026-12-27-90): a group with a role, and channels.
import { afterEach, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { inviteRequestSchema } from "../../shared/identity/types.ts";
import { createArrivals } from "./arrivals.ts";
import { readAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { createMessengers } from "./messengers.ts";
import { createOnboarding } from "./onboarding.ts";
import { createOrg } from "./org.ts";
import { createPerson, findPerson } from "./people.ts";
import { createProfile, getProfile } from "./profiles.ts";
import { activePerson, identityContext, mailedToken, manualClock, recordingMail, temporaryIdentity } from "./test-fixtures.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });
const CLIENT = { origin: "203.0.113.7" }, EMAIL = "new.buyer@acme.test";

function fixture() {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const clock = manualClock(), mail = recordingMail();
  // Whoever invites and nothing else administrative; and the same with the channels of the organization.
  const everyday = getProfile(db, "member")!.permissions;
  const profile = (name: string, ...more: Permission[]) => createProfile(db, "cli", { name, requiresCode: false, permissions: [...new Set([...everyday, "people.manage" as const, ...more])] }).id;
  const person = (name: string, profile: string) => activePerson(db, `${name}@acme.test`, profile).id;
  const owner = person("owner", "owner"), admin = person("admin", "admin"), inviter = person("rui", profile("Inviter", "connections.own")), connector = person("ada", profile("Connector", "connectors.manage"));
  const org = createOrg(db), messengers = createMessengers(db, org.read, clock.now);
  messengers.judgeWith({
    bot: (id) => (id === "quotes" ? { name: "Quotes", owner: null, own: false } : id === "of-rui" ? { name: "Rui's", owner: inviter, own: true } : null),
    ownBotOf: (id) => (id === inviter ? "of-rui" : null), gaps: () => ({}),
  });
  const unit = (name: string) => org.createUnit(owner, { name }).id;
  const buying = unit("Buying"), night = unit("Night shift");
  // Rui answers for Buying, so manages it, and not the night shift, which has its own responsible.
  org.setPerson(owner, buying, inviter, "responsible"); org.setPerson(owner, night, admin, "responsible");
  const channel = (name: string) => messengers.add(admin, { kind: "simulated", name, place: { at: "company" }, default: { bot: "quotes" } }).id;
  const sales = channel("Sales"), support = channel("Support");
  const own = messengers.add(inviter, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-rui" } }).id;
  const arrivals = createArrivals(db, { org, messengers, now: clock.now });
  const onboarding = createOnboarding(identityContext(db, mail, clock.now), {}, arrivals);
  const invite = (by: string, arrival?: Parameters<typeof onboarding.invite>[1]["arrival"], email = EMAIL) =>
    onboarding.invite(by, { email, profileId: "member", ...(arrival === undefined ? {} : { arrival }) }, CLIENT);
  const idOf = () => findPerson(db, EMAIL)!.id;
  const audited = () => readAudit(db, { limit: 200 }).events.filter(({ event }) => event.startsWith("invite.arrival")).reverse();
  return { db, clock, mail, owner, admin, inviter, connector, org, messengers, buying, night, sales, support, own, arrivals, onboarding, invite, idOf, audited };
}

describe("the request of an invitation", () => {
  it("is a group with a role and channels, each optional, with nothing it does not know", () => {
    const read = (arrival: unknown) => inviteRequestSchema.safeParse({ email: EMAIL, profileId: "member", arrival }).success;
    for (const good of [undefined, null, {}, { unit: "u" }, { unit: "u", role: "responsible" }, { channels: ["a", "b"] }]) expect(read(good), JSON.stringify(good)).toBe(true);
    for (const bad of [{ role: "member" }, { unit: "u", role: "boss" }, { channels: ["a", "a"] }, { channels: Array.from({ length: 21 }, (_, at) => `c${at}`) }, { phone: "+5511999990000" }]) expect(read(bad), JSON.stringify(bad)).toBe(false);
  });
});

describe("what is asked for who is invited", () => {
  it("is kept whole, waiting, with who asked", async () => {
    const f = fixture();
    expect(await f.invite(f.admin, { unit: f.night, role: "responsible", channels: [f.sales, f.support] })).toMatchObject({ status: "done" });
    expect(f.arrivals.of(f.idOf())).toEqual({
      by: f.admin, unit: f.night, role: "responsible", unitState: "waits", channels: [{ id: f.sales, state: "waits" }, { id: f.support, state: "waits" }],
    });
  });

  it("puts a person in a group as a member when no role is named, and takes channels with no group", async () => {
    const f = fixture();
    await f.invite(f.inviter, { unit: f.buying });
    expect(f.arrivals.of(f.idOf())).toMatchObject({ unit: f.buying, role: "member", channels: [] });
    await f.invite(f.connector, { channels: [f.sales] });
    expect(f.arrivals.of(f.idOf())).toEqual({ by: f.connector, unit: null, role: null, unitState: null, channels: [{ id: f.sales, state: "waits" }] });
  });

  it("is nothing for an invitation without it, or with an empty one", async () => {
    const f = fixture();
    await f.invite(f.admin);
    expect(f.arrivals.of(f.idOf())).toBeNull();
    await f.invite(f.admin, {});
    expect(f.arrivals.of(f.idOf())).toBeNull();
    expect(f.audited()).toEqual([]);
  });

  it.each([
    ["a group they do not manage", (f: ReturnType<typeof fixture>) => [f.inviter, { unit: f.night }], "arrival-denied", "unit"],
    ["the responsible of a group, without org.manage", (f: ReturnType<typeof fixture>) => [f.inviter, { unit: f.buying, role: "responsible" }], "arrival-denied", "role"],
    ["a group that is not there", (f: ReturnType<typeof fixture>) => [f.admin, { unit: "nowhere" }], "arrival-missing", "unit"],
    ["a channel of the organization they do not manage", (f: ReturnType<typeof fixture>) => [f.inviter, { unit: f.buying, channels: [f.sales] }], "arrival-missing", "channels"],
    ["a channel that is not there, beside a good one", (f: ReturnType<typeof fixture>) => [f.admin, { channels: [f.sales, "nowhere"] }], "arrival-missing", "channels"],
    ["somebody's own channel, for who holds every permission", (f: ReturnType<typeof fixture>) => [f.owner, { channels: [f.own] }], "arrival-missing", "channels"],
    ["their own channel", (f: ReturnType<typeof fixture>) => [f.inviter, { channels: [f.own] }], "arrival-missing", "channels"],
  ] as const)("refuses the whole invitation for %s, before anybody is made or mailed", async (_name, ask, status, reason) => {
    const f = fixture(), [by, wish] = ask(f);
    expect(await f.invite(by as string, wish as never)).toEqual({ status, reason });
    expect(findPerson(f.db, EMAIL)).toBeNull();
    expect([f.mail.sent, f.audited()]).toEqual([[], []]);
  });

  it("refuses an archived group, and a channel whose group's responsible sees it but does not manage it", async () => {
    const f = fixture(), old = f.org.createUnit(f.owner, { name: "Old" }).id;
    f.org.archiveUnit(f.owner, old, { bots: 0 });
    expect(await f.invite(f.owner, { unit: old })).toEqual({ status: "arrival-missing", reason: "unit" });
    const near = f.messengers.add(f.admin, { kind: "simulated", name: "Buying line", place: { at: "unit", id: f.buying }, default: { bot: "quotes" } }).id;
    expect(await f.invite(f.inviter, { channels: [near] })).toEqual({ status: "arrival-denied", reason: "channels" });
  });

  it("leaves the invitation there was as it was when the new request is refused", async () => {
    const f = fixture();
    await f.invite(f.admin, { unit: f.night });
    const before = f.arrivals.of(f.idOf());
    expect(await f.invite(f.inviter, { unit: f.night })).toEqual({ status: "arrival-denied", reason: "unit" });
    expect(f.arrivals.of(f.idOf())).toEqual(before);
  });
});

describe("an invitation made again", () => {
  it("keeps what was asked when it says nothing, drops it with null, and replaces it whole with who asks now", async () => {
    const f = fixture();
    await f.invite(f.admin, { unit: f.buying, channels: [f.sales] });
    const first = f.arrivals.of(f.idOf());
    await f.invite(f.owner);
    await f.onboarding.resendInvite(f.owner, f.idOf(), CLIENT);
    expect(f.arrivals.of(f.idOf())).toEqual(first);
    await f.invite(f.owner, { channels: [f.support] });
    expect(f.arrivals.of(f.idOf())).toEqual({ by: f.owner, unit: null, role: null, unitState: null, channels: [{ id: f.support, state: "waits" }] });
    await f.invite(f.admin, null);
    expect(f.arrivals.of(f.idOf())).toBeNull();
  });

  it("takes the request with it when it is cancelled, and a channel that is removed leaves the request", async () => {
    const f = fixture();
    await f.invite(f.admin, { unit: f.buying, channels: [f.sales, f.support] });
    f.messengers.remove(f.admin, f.sales, f.messengers.channel(f.sales)!.revision);
    expect(f.arrivals.of(f.idOf())).toMatchObject({ unit: f.buying, channels: [{ id: f.support, state: "waits" }] });
    const id = f.idOf();
    expect(f.onboarding.cancelInvite(f.admin, id, CLIENT)).toEqual({ status: "done" });
    expect(f.arrivals.of(id)).toBeNull();
    for (const table of ["person_arrivals", "person_arrival_channels"]) expect(f.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
  });
});

describe("the audit of a request", () => {
  it("says the group, the role and the channels by id, and never the address", async () => {
    const f = fixture();
    await f.invite(f.admin, { unit: f.buying, channels: [f.sales, f.support] });
    await f.invite(f.owner, null);
    const id = f.idOf();
    expect(f.audited()).toEqual([
      expect.objectContaining({ event: "invite.arrival-asked", actor: f.admin, target: id, details: { unit: f.buying, role: "member", channels: `${f.sales}, ${f.support}` } }),
      expect.objectContaining({ event: "invite.arrival-dropped", actor: f.owner, target: id, details: {} }),
    ]);
    expect(JSON.stringify(f.audited())).not.toMatch(/new\.buyer|acme\.test/);
  });

  it("is written with the invitation or not at all", () => {
    const f = fixture(), person = createPerson(f.db, { email: EMAIL, profileId: "member", state: "invited" }, f.admin);
    expect(() => withTransaction(f.db, () => { f.arrivals.keep(f.admin, person.id, { unit: f.buying }); throw new Error("stop"); })).toThrow("stop");
    expect([f.arrivals.of(person.id), f.audited()]).toEqual([null, []]);
  });
});

describe("who still has something waiting", () => {
  it("is who came in and has a part not done, never who has yet to accept", async () => {
    const f = fixture();
    await f.invite(f.admin, { unit: f.buying, channels: [f.sales] });
    expect(f.arrivals.waiting()).toEqual([]);
    const token = mailedToken(f.mail, "convite");
    expect(await f.onboarding.acceptInvite({ token, name: "New Buyer", password: "a long enough passphrase 7" }, CLIENT)).toMatchObject({ status: "done" });
    expect(f.arrivals.waiting()).toEqual([f.idOf()]);
    f.db.exec("UPDATE person_arrivals SET unit_state = 'done'");
    expect(f.arrivals.waiting()).toEqual([f.idOf()]);
    f.db.exec("UPDATE person_arrival_channels SET state = 'done'");
    expect(f.arrivals.waiting()).toEqual([]);
  });
});

describe("coming in", () => {
  it("is refused, with nothing of the request done, once whoever invited may not manage people", async () => {
    const f = fixture();
    await f.invite(f.admin, { unit: f.buying });
    const token = mailedToken(f.mail, "convite");
    f.db.prepare("UPDATE people SET profile_id = 'member' WHERE id = ?").run(f.admin);
    expect(await f.onboarding.acceptInvite({ token, name: "New Buyer", password: "harbor-violet-27-lantern" }, CLIENT)).toEqual({ status: "link" });
    expect([f.arrivals.of(f.idOf())!.unitState, f.arrivals.waiting()]).toEqual(["waits", []]);
  });
});

describe("a part of the request", () => {
  it("is settled once, and audited as it is, with why when it was not done", async () => {
    const f = fixture();
    await f.invite(f.admin, { unit: f.buying, role: "responsible", channels: [f.sales, f.support] });
    const id = f.idOf();
    expect(f.arrivals.settle(id, { unit: "done" })).toBe(true);
    expect(f.arrivals.settle(id, { unit: "denied" })).toBe(false);
    expect(f.arrivals.settle(id, { channel: f.sales, state: "off" })).toBe(true);
    expect(f.arrivals.settle(id, { channel: f.sales, state: "done" })).toBe(false);
    expect(f.arrivals.of(id)).toMatchObject({ unitState: "done", channels: [{ id: f.sales, state: "off" }, { id: f.support, state: "waits" }] });
    expect(f.audited().slice(1)).toEqual([
      expect.objectContaining({ event: "invite.arrival-done", actor: f.admin, target: id, details: { unit: f.buying, role: "responsible" } }),
      expect.objectContaining({ event: "invite.arrival-refused", actor: f.admin, target: id, details: { channel: f.sales, reason: "off" } }),
    ]);
  });
});
