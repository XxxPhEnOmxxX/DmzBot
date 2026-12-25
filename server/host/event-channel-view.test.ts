import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { BotAccessLevel } from "../../shared/bot-access.ts";
import type { FlowDocument } from "../../shared/event-channel.ts";
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { openEventChannels } from "../event-channels/store.ts";
import { testSession } from "../testing/session.ts";
import { editorOf } from "./automation-authority.ts";
import { createChannelViews } from "./event-channel-view.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const UNITS: [string, string][] = [["u_desk", "Desk"], ["u_other", "Other"]], IN_UNIT: Record<string, string[]> = { u_desk: ["a"], u_other: ["theirs"] };
/** By the address each test session is for. */
const RESPONDS: Record<string, string[]> = {};
const cleanup: (() => unknown)[] = [];
afterEach(() => { for (const undo of cleanup.splice(0).toReversed()) undo(); });

function world(slots: Record<string, SlotFilling>, levels: Record<string, "view" | "chat" | "edit">, owner?: string) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-view-")), channels = openEventChannels(dir);
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }), () => channels.close());
  const channel = channels.create({ flow, slots, log: true, by: "p_someone", ...(owner ? { unit: owner } : {}) });
  const views = createChannelViews({
    channels, refused: () => null, visible: () => ({ level: (id) => levels[id] ?? "none", thread: (id) => id !== "t-hidden" }),
    people: { permissionsOf: () => new Set<Permission>(["webhooks.create"]) }, level: (_person, id) => levels[id] ?? "none",
    bot: (id) => (["a", "b", "theirs"].includes(id) ? {} : null), team: (key) => (key === "sales" ? { name: "Sales" } : null), departments: () => new Map([["Sales", "sales"]]),
    units: () => new Map(UNITS), respondsFor: (person, unit) => (RESPONDS[person] ?? []).includes(unit), members: (filling) => ("unit" in filling ? IN_UNIT[filling.unit] ?? [] : []),
  });
  const of = (...permissions: Permission[]) => { const auth = testSession({ email: "me@acme.test", permissions }); return [views.sees(auth, channel), views.mayChange(auth, channel)]; };
  /** What someone who responds for these groups sees and may change. */
  const responsible = (units: string[]) => {
    const who = { person: "p_resp" };
    RESPONDS.p_resp = units;
    return [views.sees(who, channel), views.mayChange(who, channel)];
  };
  return { channel, channels, views, of, responsible };
}

describe("a channel's readers and editors", () => {
  it("are kept out by a bot they do not see, a manager too", () => {
    const { of } = world({ x: { bots: ["a"] }, y: { bots: ["theirs"] } }, { a: "edit" });
    expect([of("webhooks.create"), of("webhooks.create", "bots.manage")]).toEqual([[false, false], [false, false]]);
  });

  it("change it only with the permission and every bot of its own to edit", () => {
    const slots = { x: { bots: ["a"] }, y: { bots: ["b"] } };
    expect(world(slots, { a: "edit", b: "chat" }).of("webhooks.create")).toEqual([true, false]);
    expect(world(slots, { a: "edit", b: "edit" }).of()).toEqual([true, false]);
    expect(world(slots, { a: "edit", b: "edit" }).of("webhooks.create")).toEqual([true, true]);
  });

  it("are managers alone for a department, an empty channel, or one whose bots are gone", () => {
    for (const slots of [{ x: { team: "sales" } }, {}, { x: { bots: ["gone"] } }] as Record<string, SlotFilling>[]) {
      const { of } = world(slots, { a: "edit" });
      expect([of("webhooks.create")[0], of("webhooks.create", "bots.manage")]).toEqual([false, [true, true]]);
    }
  });

  it("are offered the departments, by key and name, only when they may put one in it", () => {
    const { views } = world({}, {});
    expect(views.departments(testSession({ permissions: ["webhooks.create", "bots.manage"] }))).toEqual([{ key: "sales", name: "Sales" }]);
    expect(views.departments(testSession({ permissions: ["webhooks.create"] }))).toEqual([]);
  });

  it("put in it only bots they edit, whatever is sent as an edit", () => {
    const { views } = world({}, { a: "edit", b: "chat" }), me = testSession({ permissions: ["webhooks.create"] }), boss = testSession({ permissions: ["webhooks.create", "bots.manage"] });
    const put = (auth: typeof me, to: unknown) => views.mayPut(auth, [{ slot: "x", to }]);
    expect([put(me, { bots: ["a"] }), put(me, null), put(me, { bots: ["a", "b"] }), put(me, { bots: ["gone"] }), put(me, { team: "sales" }), put(boss, { team: "sales" })]).toEqual([true, true, false, false, false, true]);
    for (const odd of [undefined, null, "x", {}, [null], [7], [{ slot: "x" }], [{ slot: "x", to: { bots: "a" } }]]) expect(views.mayPut(me, odd)).toBe(true);
  });
});

it("names a department and tells how often a channel asks", () => {
  const { channel, views } = world({ x: { team: "sales" }, y: { bots: ["a"] } }, { a: "edit" }), auth = testSession({ permissions: ["bots.manage"] });
  const polled = structuredClone(channel);
  Object.assign(polled.flow.nodes.find(({ type }) => type === "source")!, { mode: "poll", poll: { everyMinutes: 5 } });
  expect(views.view(auth, polled)).toMatchObject({ source: { mode: "poll", everyMinutes: 5 }, slots: [{ slot: "x", team: "sales", name: "Sales" }, { slot: "y", bots: ["a"] }], sample: null, missed: null, requests: [], refused: null });
  expect(editorOf(auth)).toBeTruthy();
});

it("tells what a channel took in, and which conversation asked for a change, only to who sees them", () => {
  const { channel, channels, views } = world({ x: { bots: ["theirs"] } }, {}), auth = testSession({ permissions: ["webhooks.create"] });
  const told = (level: "view" | "chat") => {
    const asks = [{ id: "r1", at: 1, by: { bot: "a", thread: "t-1" } }, { id: "r2", at: 2, by: { bot: "a", thread: "t-hidden" } }];
    const seen = createChannelViews({
      channels: { ...channels, sampled: () => ({ since: 1, events: 7 }), requests: () => asks } as unknown as typeof channels, refused: () => ({ count: 2, lastAt: 1 }),
      visible: () => ({ level: () => level, thread: (id) => id !== "t-hidden" }), people: { permissionsOf: () => null }, level: () => "none", bot: () => ({}), team: () => null, departments: () => new Map(), units: () => new Map(), respondsFor: () => false, members: () => [],
    }).view(auth, channel);
    return [seen.sample, seen.refused, seen.requests.map(({ thread }) => thread)];
  };
  expect(views.view(auth, channel)).toMatchObject({ canRead: false });
  expect(told("view")).toEqual([null, null, []]);
  expect(told("chat")).toEqual([{ since: 1, events: 7 }, { count: 2, lastAt: 1 }, ["t-1"]]);
});

it("gives a bot's turn exactly what its person has on the screen", () => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-view-")), channels = openEventChannels(dir);
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }), () => channels.close());
  const people = (["view", "chat", "edit"] as const).flatMap((level) => ([[], ["webhooks.create"], ["webhooks.create", "bots.manage"], ["bots.manage"]] as Permission[][]).map((permissions, at) => {
    const auth = testSession({ email: `${level}${at}@acme.test`, permissions });
    return { auth, person: editorOf(auth)!.person, permissions: new Set(permissions), levels: { a: level, b: "edit" } as Record<string, "view" | "chat" | "edit"> };
  }));
  const of = (person: string) => people.find((one) => one.person === person)!, level = (person: string, id: string): BotAccessLevel => of(person).levels[id] ?? "none";
  const views = createChannelViews({
    channels, refused: () => null, people: { permissionsOf: (person) => of(person).permissions }, level,
    visible: (auth) => { const { person } = editorOf(auth)!; return { level: (id) => level(person, id), thread: () => false }; },
    bot: (id) => (["a", "b", "theirs"].includes(id) ? {} : null), team: () => null, departments: () => new Map([["Sales", "sales"]]), units: () => new Map(), respondsFor: () => false, members: () => [],
  });
  const fillings: Record<string, SlotFilling>[] = [{}, { s: { bots: ["a"] } }, { s: { bots: ["b"] } }, { s: { bots: ["b", "theirs"] } }, { s: { team: "sales" } }, { s: { bots: ["gone"] } }];
  let allowed = 0;
  for (const slots of fillings) for (const by of ["p_someone", people[0]!.person]) {
    const channel = channels.create({ flow, slots, log: true, by }), edits = Object.entries(slots).map(([slot, to]) => ({ slot, to }));
    for (const { auth, person } of people) {
      const [screen, turn] = [auth, { person }].map((who) => [views.sees(who, channel), views.readsLog(who, channel), views.mayChange(who, channel), views.mayCreate(who), views.mayPut(who, edits), views.view(who, channel), views.departments(who)]);
      expect(turn).toEqual(screen);
      if (turn![2]) allowed += 1;
    }
  }
  expect(allowed).toBeGreaterThan(0);
});

describe("a channel of a group", () => {
  const slots = { x: { unit: "u_desk" } };

  it("is seen and changed by who responds for the group and by who manages every bot", () => {
    const { responsible, of } = world(slots, { a: "edit" }, "u_desk");
    expect(responsible(["u_desk"])).toEqual([true, true]);
    expect(of("webhooks.create", "bots.manage")).toEqual([true, true]);
  });

  it("is not for who responds for a sibling group, for a member, or for who only manages the organisation", () => {
    const { responsible, of } = world(slots, { a: "edit" }, "u_desk");
    expect(responsible(["u_other"])).toEqual([false, false]);
    expect(responsible([])).toEqual([false, false]);
    expect(of("webhooks.create", "org.manage")).toEqual([false, false]);
  });

  it("takes the permission for channels and every bot of its slots to edit", () => {
    expect(world(slots, { a: "chat" }, "u_desk").responsible(["u_desk"])).toEqual([true, false]);
    expect(world(slots, {}, "u_desk").responsible(["u_desk"])).toEqual([false, false]);
    const { views, channel } = world(slots, { a: "edit" }, "u_desk");
    RESPONDS.p_resp = ["u_desk"];
    expect(views.mayChange({ person: "p_resp" }, channel)).toBe(true);
  });

  it("lets its responsible put in only groups they respond for, and keeps the organisation's channels as they were", () => {
    const { views, channel } = world(slots, { a: "edit" }, "u_desk"), who = { person: "p_resp" };
    RESPONDS.p_resp = ["u_desk"];
    const put = (...edits: unknown[]) => views.mayPut(who, edits, channel);
    expect([put({ slot: "x", to: { unit: "u_desk" } }), put({ slot: "x", to: { unit: "u_other" } }), put({ slot: "x", to: { team: "sales" } })]).toEqual([true, false, false]);
    expect([put({ channel: { unit: "u_other" } }), put({ channel: { unit: null } })]).toEqual([false, false]);
    // A new channel, or one of the organisation, takes a group only for a channel of theirs.
    expect(views.mayPut(who, [{ slot: "x", to: { unit: "u_desk" } }])).toBe(false);
    expect(views.mayPut(who, [{ channel: { unit: "u_desk" } }, { slot: "x", to: { unit: "u_desk" } }])).toBe(true);
    const boss = testSession({ permissions: ["webhooks.create", "bots.manage"] });
    expect(views.mayPut(boss, [{ channel: { unit: "u_other" } }, { slot: "x", to: { unit: "u_desk" } }])).toBe(true);
  });

  it("offers groups by id and path, and names its own", () => {
    const { views, channel } = world(slots, { a: "edit" }, "u_desk");
    RESPONDS.p_resp = ["u_desk"];
    expect(views.groups({ person: "p_resp" })).toEqual([{ id: "u_desk", name: "Desk" }]);
    expect(views.groups(testSession({ permissions: ["bots.manage"] }))).toEqual([{ id: "u_desk", name: "Desk" }, { id: "u_other", name: "Other" }]);
    expect(views.view({ person: "p_resp" }, channel)).toMatchObject({ unit: { id: "u_desk", name: "Desk" }, slots: [{ slot: "x", unit: "u_desk", name: "Desk" }] });
  });
});
