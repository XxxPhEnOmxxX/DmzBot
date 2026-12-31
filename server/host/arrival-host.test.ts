// What was asked for a person as they were invited, carried out once they came in (2026-12-27-90, "A chegada").
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import type { Arrival } from "../../shared/identity/types.ts";
import { createArrivals } from "../identity/arrivals.ts";
import { createManages } from "../identity/manages.ts";
import { createMessengers, MessengerError } from "../identity/messengers.ts";
import { createOrg } from "../identity/org.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { createPerson } from "../identity/people.ts";
import { createProfile, getProfile } from "../identity/profiles.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import { createChanges } from "../studio/changes.ts";
import { configureUnitAccess } from "../unit-access.ts";
import { createArrivalHost, type ArrivalHostDeps } from "./arrival-host.ts";
import { createOrgSetupHost } from "./org-setup-host.ts";

const closes: (() => void)[] = [];
afterEach(() => { configureUnitAccess(null); for (const close of closes.splice(0)) close(); });

const GENERIC = "New Buyer came in, but part of what their invitation asked for was not done.";

function fixture(more: Partial<ArrivalHostDeps> = {}) {
  const { db, close } = temporaryIdentity(), dir = mkdtempSync(join(tmpdir(), "dmz-arrival-"));
  closes.push(close, () => rmSync(dir, { recursive: true, force: true }));
  const everyday = getProfile(db, "member")!.permissions;
  const profile = (name: string, ...plus: Permission[]) => createProfile(db, "cli", { name, requiresCode: false, permissions: [...new Set([...everyday, ...plus])] }).id;
  const person = (name: string, of = "member") => activePerson(db, `${name}@acme.test`, of).id;
  const owner = person("owner", "owner"), rui = person("rui", profile("Inviter", "people.manage", "connectors.manage")), ada = person("ada", profile("People", "people.manage"));
  const lia = person("lia", profile("Connector", "connectors.manage")), mia = person("mia");
  const org = createOrg(db), people = createPeopleDirectory(db), manages = createManages(db, org.read), messengers = createMessengers(db, org.read), changes = createChanges(db);
  messengers.judgeWith({ bot: () => ({ name: "Quotes", owner: null, own: false }), ownBotOf: () => null, gaps: () => ({}) });
  const arrivals = createArrivals(db, { org, messengers });
  const buying = org.createUnit(owner, { name: "Buying" }).id;
  org.setPerson(owner, buying, rui, "responsible"); org.setPerson(owner, buying, lia, "responsible");
  const channel = (name: string) => messengers.add(owner, { kind: "simulated", name, place: { at: "company" }, default: { bot: "quotes" } }).id;
  const sales = channel("Sales"), support = channel("Support");
  const newcomer = createPerson(db, { email: "new.buyer@acme.test", profileId: "member", name: "New Buyer", state: "invited" }, "cli").id;
  const setup = createOrgSetupHost({
    dataDir: dir, identity: { org, manages, people, onPersonChanged: () => {}, resourceGrants: createResourceGrants(db), studio: { changes } },
    store: () => ({ groups: [], bots: [], bot: () => undefined, patchBot: () => {} }), assertIdle: () => {}, accessChanged: () => {}, announce: () => {}, language: () => "en",
  } as unknown as Parameters<typeof createOrgSetupHost>[0]);

  const did: string[] = [], notices: { to: string; title: string; text: string }[] = [], failed: unknown[] = [], linked = new Set<string>();
  const refusals = new Map<string, () => unknown>();
  const named = new Map([[owner, "owner"], [rui, "rui"], [ada, "ada"], [lia, "lia"], [mia, "mia"]].map(([id, name]) => [personKeyOf(id!), name!]));
  const scheduled: { ms: number; run(): void }[] = [];
  const deps: ArrivalHostDeps = {
    later: (run, ms) => { scheduled.push({ run, ms }); },
    identity: { arrivals, people, org, manages, messengers }, write: setup.studio.write, changed: () => {},
    ensureOwn: (key) => { did.push(`bot of ${key === personKeyOf(newcomer) ? "the newcomer" : key}`); return {}; },
    channels: () => ({
      of: () => ({ channels: [...linked].map((id) => ({ id, linked: true })) }) as never,
      invite: async (by, to, id) => { const refusal = refusals.get(id); if (refusal) throw refusal(); expect(to).toBe(newcomer); did.push(`${named.get(personKeyOf(by))} invites to ${id === sales ? "Sales" : "Support"}`); return { until: 1 }; },
    }),
    inbox: () => ({ deliver: (to: string, { title, text }: { title: string; text: string }) => { notices.push({ to: named.get(to) ?? to, title, text }); } }) as never,
    language: () => "en", report: (error) => { failed.push(error); }, ...more,
  };
  const host = createArrivalHost(deps);
  const ask = (wish: Arrival, by = rui) => arrivals.keep(by, newcomer, wish);
  const enter = () => { db.prepare("UPDATE people SET state = 'active' WHERE id = ?").run(newcomer); };
  const comeIn = async (wish: Arrival, by = rui) => { ask(wish, by); enter(); await host.arrived(newcomer); };
  const disable = (id: string) => db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(id);
  const refuse = (id: string, code: ConstructorParameters<typeof MessengerError>[0]) => refusals.set(id, () => new MessengerError(code));
  const told = () => notices.map(({ to, text }) => [to, text]).sort();
  const states = () => { const kept = arrivals.of(newcomer)!; return [kept.unitState, ...kept.channels.map(({ state }) => state)]; };
  const history = () => db.prepare("SELECT id FROM org_changes ORDER BY at, rowid").all().map(({ id }) => changes.find(String(id)));
  const role = () => org.read().people.get(buying)?.get(newcomer);
  /** The next try, run to its end. */
  const again = async () => { scheduled.shift()!.run(); await host.arrived(newcomer); };
  return { again, scheduled, db, host, deps, org, arrivals, buying, sales, support, owner, rui, ada, lia, mia, newcomer, did, notices, failed, linked, refusals, ask, enter, comeIn, disable, refuse, told, states, role, history };
}

describe("once a person came in", () => {
  it("puts them in the group in the name of whoever invited, then gives them a bot and invites them to the channels", async () => {
    const f = fixture();
    await f.comeIn({ unit: f.buying, role: "member", channels: [f.sales, f.support] });
    expect(f.role()).toBe("member");
    expect(f.history()).toMatchObject([{ by: f.rui, via: "screen", operations: [{ op: "add_person", group: f.buying, person: f.newcomer, role: "member" }] }]);
    expect(f.did).toEqual(["bot of the newcomer", "rui invites to Sales", "rui invites to Support"]);
    expect(f.states()).toEqual(["done", "done", "done"]);
    expect([f.notices, f.failed]).toEqual([[], []]);
  });

  it("writes nothing for an invitation that asked for nothing", async () => {
    const f = fixture();
    f.enter();
    const before = f.db.prepare("SELECT total_changes() AS n").get()!.n;
    await f.host.arrived(f.newcomer);
    expect(f.db.prepare("SELECT total_changes() AS n").get()!.n).toBe(before);
    expect(f.did).toEqual([]);
  });

  it("does nothing for someone who has not come in", async () => {
    const f = fixture();
    f.ask({ unit: f.buying, channels: [f.sales] });
    await f.host.arrived(f.newcomer);
    expect([f.role(), f.did, f.states()]).toEqual([undefined, [], ["waits", "waits"]]);
  });

  it("leaves who is in the group already as they are there, and does not invite to a channel they are linked on", async () => {
    const f = fixture();
    f.ask({ unit: f.buying, role: "member", channels: [f.sales] });
    f.enter();
    f.org.setPerson(f.owner, f.buying, f.newcomer, "responsible");
    f.linked.add(f.sales);
    await f.host.arrived(f.newcomer);
    expect([f.role(), f.did, f.states()]).toEqual(["responsible", ["bot of the newcomer"], ["done", "done"]]);
  });

  it("never fails whoever says they came in, whatever breaks", async () => {
    const f = fixture(), broken = createArrivalHost({ ...f.deps, identity: { ...f.deps.identity, arrivals: { ...f.arrivals, of: () => { throw new Error("disk"); } } } });
    await expect(broken.arrived(f.newcomer)).resolves.toBeUndefined();
    expect([f.failed.length, f.scheduled.length, f.notices]).toEqual([1, 1, []]);
  });

  it("does it once when two ask at the same time", async () => {
    const f = fixture();
    f.ask({ unit: f.buying, channels: [f.sales] });
    f.enter();
    await Promise.all([f.host.arrived(f.newcomer), f.host.arrived(f.newcomer), f.host.resume()]);
    expect(f.did).toEqual(["bot of the newcomer", "rui invites to Sales"]);
  });
});

describe("what could not be done", () => {
  it.each([["off", "off"], ["never-in", "nobody"], ["person", "nobody"], ["mail", "mail"], ["denied", "denied"], ["missing", "denied"]] as const)("keeps why a channel refused with %s, and does the rest", async (code, kept) => {
    const f = fixture();
    f.refuse(f.sales, code);
    await f.comeIn({ unit: f.buying, channels: [f.sales, f.support] });
    expect(f.states()).toEqual(["done", kept, "done"]);
    expect(f.role()).toBe("member");
  });

  it("keeps why the group refused, and does the rest", async () => {
    const lost = fixture();
    lost.ask({ unit: lost.buying, channels: [lost.sales] });
    lost.org.removePerson(lost.owner, lost.buying, lost.rui);
    lost.enter();
    await lost.host.arrived(lost.newcomer);
    expect([lost.states(), lost.role()]).toEqual([["denied", "done"], undefined]);
    const closed = fixture();
    closed.ask({ unit: closed.buying, channels: [closed.sales] });
    closed.org.archiveUnit(closed.owner, closed.buying, { bots: 0 });
    closed.enter();
    await closed.host.arrived(closed.newcomer);
    expect(closed.states()).toEqual(["archived", "done"]);
  });

  it("asks for the whole authority again: who may no longer name a responsible names none", async () => {
    const f = fixture();
    await f.comeIn({ unit: f.buying, role: "responsible" });
    expect([f.states(), f.role()]).toEqual([["denied"], undefined]);
  });

  it("does nothing in the name of someone turned off meanwhile", async () => {
    const f = fixture();
    f.ask({ unit: f.buying, channels: [f.sales] });
    f.enter(); f.disable(f.rui);
    await f.host.arrived(f.newcomer);
    expect([f.states(), f.role(), f.did]).toEqual([["inviter", "inviter"], undefined, []]);
  });

  it("goes on after what nobody foresaw, which keeps what a start takes up again", async () => {
    const f = fixture();
    f.refusals.set(f.sales, () => new Error("disk"));
    await f.comeIn({ unit: f.buying, channels: [f.sales, f.support] });
    expect([f.states(), f.failed.length, f.told()]).toEqual([["done", "waits", "done"], 1, [["rui", GENERIC]]]);
    f.refusals.clear();
    await createArrivalHost(f.deps).resume();
    expect(f.states()).toEqual(["done", "done", "done"]);
    expect(f.did.filter((one) => one.endsWith("Support"))).toHaveLength(1);
  });

  it("takes up at the start what a stop left between the group and the channels, with the group done once", async () => {
    const f = fixture();
    f.ask({ unit: f.buying, channels: [f.sales] });
    f.enter();
    let release = () => {};
    const stopped = createArrivalHost({ ...f.deps, channels: () => ({ of: () => ({ channels: [] }) as never, invite: () => new Promise((resolve) => { release = () => resolve({ until: 1 }); }) }) });
    void stopped.arrived(f.newcomer);
    await Promise.resolve();
    expect(f.states()).toEqual(["done", "waits"]);
    await createArrivalHost(f.deps).resume();
    expect([f.states(), f.did.filter((one) => one.includes("invites"))]).toEqual([["done", "done"], ["rui invites to Sales"]]);
    expect(f.history()).toHaveLength(1);
    release();
  });

  it("does not take nobody serving them as an answer while their bot could not be made", async () => {
    const f = fixture({ ensureOwn: () => { throw new Error("disk"); } });
    f.refuse(f.sales, "never-in");
    await f.comeIn({ channels: [f.sales, f.support] });
    expect([f.states(), f.told()]).toEqual([[null, "waits", "done"], [["rui", GENERIC]]]);
  });

  it("leaves the channels waiting while they do not work on this server", async () => {
    const f = fixture({ channels: () => null });
    await f.comeIn({ unit: f.buying, channels: [f.sales] });
    expect([f.states(), f.notices, f.scheduled]).toEqual([["done", "waits"], [], []]);
  });
});

describe("who is told, once for each arrival", () => {
  it("whoever invited, with what and why, while they manage the group and see the channels", async () => {
    const f = fixture();
    f.refuse(f.sales, "off"); f.refuse(f.support, "mail");
    await f.comeIn({ unit: f.buying, channels: [f.sales, f.support] });
    expect(f.told()).toEqual([["rui", "New Buyer came in. Not done: channel Sales (the channel is off); channel Support (the e-mail was not sent)."]]);
  });

  it("whoever invited, without a name or a reason, once they do not manage the group", async () => {
    const f = fixture();
    f.ask({ unit: f.buying, channels: [f.sales] });
    f.org.removePerson(f.owner, f.buying, f.rui); f.refuse(f.sales, "off");
    f.enter();
    await f.host.arrived(f.newcomer);
    expect(f.told()).toEqual([["rui", GENERIC]]);
  });

  it("whoever invited, without a name or a reason, once they do not see a channel that failed", async () => {
    const f = fixture();
    f.ask({ unit: f.buying, channels: [f.sales] });
    f.db.prepare("UPDATE people SET profile_id = (SELECT profile_id FROM people WHERE id = ?) WHERE id = ?").run(f.ada, f.rui);
    f.refuse(f.sales, "denied");
    f.enter();
    await f.host.arrived(f.newcomer);
    expect([f.states(), f.told()]).toEqual([["done", "denied"], [["rui", GENERIC]]]);
  });

  it("with whoever invited turned off, who manages the group and sees the channels in full, and the others who manage people without a name", async () => {
    const f = fixture();
    f.ask({ unit: f.buying, channels: [f.sales] });
    f.enter(); f.disable(f.rui);
    await f.host.arrived(f.newcomer);
    const whole = "New Buyer came in. Not done: group Buying (whoever invited them is turned off); channel Sales (whoever invited them is turned off).";
    expect(f.told()).toEqual([["ada", GENERIC], ["lia", whole], ["owner", whole]]);
    for (const { title, text } of f.notices.filter(({ to }) => to === "ada")) expect(`${title} ${text}`).not.toMatch(/Buying|Sales|off/);
  });

  it("with whoever invited turned off and no group asked for, only who manages people", async () => {
    const f = fixture();
    f.ask({ channels: [f.sales] });
    f.enter(); f.disable(f.rui);
    await f.host.arrived(f.newcomer);
    expect(f.told().map(([to]) => to)).toEqual(["ada", "owner"]);
    expect(f.told()[0]![1]).toBe(GENERIC);
    expect(f.told()[1]![1]).toBe("New Buyer came in. Not done: channel Sales (whoever invited them is turned off).");
  });

  it("without a name of a group that is archived, which nobody manages any more", async () => {
    const f = fixture();
    f.ask({ unit: f.buying });
    f.org.archiveUnit(f.owner, f.buying, { bots: 0 });
    f.enter();
    await f.host.arrived(f.newcomer);
    expect([f.states(), f.told()]).toEqual([["archived"], [["rui", GENERIC]]]);
  });
});

describe("after what nobody foresaw", () => {
  const broken = async (wish: (f: ReturnType<typeof fixture>) => Arrival = (f) => ({ unit: f.buying, channels: [f.sales] })) => {
    const f = fixture();
    f.refusals.set(f.sales, () => new Error("disk"));
    await f.comeIn(wish(f));
    return f;
  };

  it("tries again without waiting for a restart, with longer waits, and tells whoever invited only once", async () => {
    const f = await broken(), waits: number[] = [];
    for (let i = 0; i < 4; i++) { waits.push(f.scheduled[0]!.ms); await f.again(); }
    expect(waits).toEqual([60_000, 600_000, 3_600_000, 3_600_000]);
    expect([f.scheduled.length, f.told()]).toEqual([1, [["rui", GENERIC]]]);
    f.refusals.clear();
    await f.again();
    expect([f.states(), f.scheduled.length, f.told()]).toEqual([["done", "done"], 0, [["rui", GENERIC]]]);
  });

  it("says what was not done and why when a later try ends it", async () => {
    const f = await broken();
    f.refuse(f.sales, "off");
    await f.again();
    expect([f.states(), f.scheduled.length]).toEqual([["done", "off"], 0]);
    expect(f.notices.map(({ text }) => text)).toEqual([GENERIC, "New Buyer came in. Not done: channel Sales (the channel is off)."]);
  });

  it("does not repeat the same words at the end to who may not be told more", async () => {
    const f = await broken();
    f.org.removePerson(f.owner, f.buying, f.rui); f.refuse(f.sales, "off");
    await f.again();
    expect([f.states(), f.told()]).toEqual([["done", "off"], [["rui", GENERIC]]]);
  });

  it("tells who manages people, by name of nothing, when whoever invited is turned off", async () => {
    const f = fixture({ channels: () => ({ of: () => { throw new Error("disk"); }, invite: async () => ({ until: 1 }) }) });
    f.ask({ channels: [f.sales] });
    f.enter(); f.disable(f.rui);
    await f.host.arrived(f.newcomer);
    expect(f.told()).toEqual([["ada", GENERIC], ["owner", GENERIC]]);
  });
});
