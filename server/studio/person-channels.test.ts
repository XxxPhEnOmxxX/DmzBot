// Each person's channels in the Studio's reading, and who is told of them (2026-12-27-90, S-Q16).
import { describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import type { PersonState } from "../../shared/identity/types.ts";
import { nodeId, studioViewSchema } from "../../shared/studio.ts";
import type { MyMessengers } from "../identity/messenger-people.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { readPersonChannels, type PersonChannelsDeps } from "./person-channels.ts";
import type { StudioViewer } from "./structure.ts";
import { studioView, type StudioDeps } from "./view.ts";

const at = (id: string) => nodeId("person", personKeyOf(id));
const person = (id: string, state: PersonState = "active") => ({ key: personKeyOf(id), id, name: `Name of ${id}`, email: `${id}@x.test`, state });
const PEOPLE = [person("ana"), person("gina"), person("lia"), person("rui", "disabled"), person("new", "invited")];
const channel = (id: string, owner: string | null = null) => ({ id, name: `Channel ${id}`, kind: "simulated", owner });
const mine = (channels: Partial<MyMessengers["channels"][number]>[], codes: Partial<MyMessengers["codes"][number]>[] = []) =>
  ({ linked: [], channels: channels.map((one) => ({ name: `Channel ${one.id}`, kind: "simulated", linked: false, ...one })), codes }) as unknown as MyMessengers;

/** Ana has every permission; who manages a channel is as the registry says. */
function read(who: string, { permissions = [], channels = [channel("desk")], linked = {}, own = mine([]), present = PEOPLE.map(({ id }) => at(id)) }:
  { permissions?: Permission[]; channels?: ReturnType<typeof channel>[]; linked?: Record<string, string[]>; own?: MyMessengers; present?: string[] } = {}) {
  const deps: PersonChannelsDeps = {
    messengers: {
      channels: () => channels as never,
      mayManage: (by, id) => { const found = channels.find((one) => one.id === id); if (!found) return false; return found.owner === null ? permissions.includes("connectors.manage") : found.owner === by; },
    },
    accounts: { of: (id) => { expect(id).toBe(who); return own; }, linkedOn: (id) => linked[id] ?? [] },
    everyone: () => PEOPLE,
  };
  const auth = { kind: "session", principal: { permissions: new Set(permissions) } } as unknown as RequestAuth;
  return readPersonChannels({ person: personKeyOf(who), auth }, deps, new Set(present));
}
const said = ({ items }: ReturnType<typeof read>) => items.map(({ holder, name, state }) => [PEOPLE.find(({ id }) => at(id) === holder)!.id, name, state]);
const EVERY: Permission[] = ["people.manage", "connectors.manage", "org.manage", "bots.manage", "server.manage", "connections.own"];

describe("the web, which everyone has", () => {
  it("is told of each person to who manages people, with the state of the account, and to the others only of themselves", () => {
    expect(said(read("ana", { permissions: ["people.manage"] }))).toEqual([["ana", "web", "active"], ["gina", "web", "active"], ["lia", "web", "active"], ["rui", "web", "inactive"], ["new", "web", "invited"]]);
    expect(said(read("lia", { permissions: ["org.manage", "bots.manage", "server.manage", "connectors.manage"] }))).toEqual([["lia", "web", "active"]]);
  });

  it("is an item of the person's node, and nothing may be done with it", () => {
    expect(read("lia").items).toEqual([{ id: `${at("lia")}/person-channel/web`, holder: at("lia"), family: "person-channel", name: "web", state: "active", meaning: "assigned", origin: { kind: "own" }, can: [] }]);
  });
});

describe("the channels of the reader's own", () => {
  it("come in the state each is in", () => {
    const own = mine(
      [{ id: "open" }, { id: "asked", asked: true }, { id: "sent", asked: true }, { id: "code" }, { id: "linked", linked: true }, { id: "again", linked: true, again: true }],
      [{ channel: "sent", how: "invite", from: { name: "L", phoneEnd: "4321" } }, { channel: "code", how: "code", from: null }, { channel: "linked", how: "code", from: { name: "Other", phoneEnd: null } }],
    );
    expect(said(read("lia", { own })).slice(1)).toEqual([["lia", "Channel open", "open"], ["lia", "Channel asked", "asked"], ["lia", "Channel sent", "waiting"], ["lia", "Channel code", "open"], ["lia", "Channel linked", "linked"], ["lia", "Channel again", "again"]]);
  });

  it("carry no name, phone or account of a messenger", () => {
    const own = mine([{ id: "sent" }], [{ channel: "sent", how: "code", from: { name: "Lia Souza", phoneEnd: "4321" }, by: "Boss" }]);
    expect(JSON.stringify(read("lia", { own }))).not.toMatch(/Lia Souza|4321|Boss/);
  });
});

describe("the channels of the others", () => {
  const linked = { desk: ["lia", "ana"], line: ["lia"], hers: ["gina"] }, channels = [channel("desk"), channel("line"), channel("hers", "lia"), channel("mine", "ana")];

  it("are told only as linked, to who manages the company's channels, who may undo them", () => {
    const view = read("ana", { permissions: ["connectors.manage"], channels, linked });
    expect(said(view)).toEqual([["ana", "web", "active"], ["lia", "Channel desk", "linked"], ["ana", "Channel desk", "linked"], ["lia", "Channel line", "linked"]]);
    expect(view.items.find(({ id }) => id === `${at("lia")}/person-channel/desk`)!.can).toEqual([{ op: "unlink_from_channel", allowed: true }]);
  });

  it("are not told to who does not manage them, whatever else they manage", () => {
    for (const permissions of [[], EVERY.filter((one) => one !== "connectors.manage")]) expect(said(read("gina", { permissions, channels, linked })).filter(([, name]) => name !== "web"), permissions.join()).toEqual([]);
  });

  it("never include someone's own channel, with every permission there is", () => {
    const view = read("ana", { permissions: EVERY, channels, linked: { ...linked, mine: ["gina"] } });
    expect(JSON.stringify(view.items)).not.toMatch(/Channel (hers|mine)/);
  });

  it("say nothing of what waits, was asked for or is to be confirmed again", () => {
    expect(said(read("ana", { permissions: EVERY, channels, linked: {} })).filter(([, name]) => name !== "web")).toEqual([]);
  });

  it("leave out who has no node in the reading", () => {
    expect(said(read("ana", { permissions: EVERY, channels, linked, present: [at("ana")] }))).toEqual([["ana", "web", "active"], ["ana", "Channel desk", "linked"]]);
  });
});

it("tells a channel once to who manages it and has it, as their own", () => {
  const own = mine([{ id: "desk", linked: true, again: true }]);
  const { items } = read("ana", { permissions: ["connectors.manage"], own, linked: { desk: ["ana"] } });
  expect(items.filter(({ name }) => name !== "web")).toMatchObject([{ name: "Channel desk", state: "again", can: [{ op: "unlink_from_channel", allowed: true }] }]);
  expect(read("lia", { own: mine([{ id: "desk", linked: true }]) }).items[1]!.can).toEqual([{ op: "unlink_from_channel", allowed: false, reason: "connectors.manage" }]);
});

it("says once, on the company, who may invite to its channels, and nothing of it on each person", () => {
  expect([...read("ana", { permissions: ["connectors.manage"] }).actions]).toEqual([["company", [{ op: "invite_to_channel", allowed: true }]]]);
  expect([...read("ana", { permissions: ["people.manage", "org.manage"] }).actions]).toEqual([["company", [{ op: "invite_to_channel", allowed: false, reason: "connectors.manage" }]]]);
});

describe("in the whole reading", () => {
  const whole = (personChannels: StudioDeps["personChannels"], open?: string[], permissions: Permission[] = ["people.manage", "connectors.manage"]) => {
    const visible = { bot: () => false, responsibleFor: () => false, groupOf: () => undefined, leadsOf: () => [] } as unknown as StudioViewer["visible"];
    const auth = { kind: "session", session: { id: "s", userId: "ana" }, principal: { permissions: new Set(permissions) } } as unknown as RequestAuth;
    const deps = {
      company: () => "Acme", org: { view: () => ({ version: 1, structure: false, units: [], reach: "open" }) }, person: () => ({ id: "ana", name: "Ana" }), bots: () => [], people: { everyone: () => PEOPLE }, holds: { heldBots: () => [], groupPause: () => ({ paused: false }) },
      apps: async () => [], items: { profileOff: () => [], servers: () => [], grants: { list: () => [], atOnce: () => () => false }, appReleased: () => false, lineOf: () => [], units: () => [], skills: () => ({ skills: [] }), memory: () => [], computer: () => undefined },
      automations: () => ({ routines: () => [], webhooks: () => [], appTriggers: () => [], channels: () => [], hasBot: () => false }), links: async () => ({ links: [], ends: () => null, personalOwner: () => null }),
      layout: { ordered: (places: unknown[]) => places }, personChannels,
    } as unknown as StudioDeps;
    return studioView({ person: personKeyOf("ana"), auth, visible }, deps, open && new Set(open));
  };
  const deps = (more: Partial<PersonChannelsDeps["accounts"]> = {}): PersonChannelsDeps => ({
    messengers: { channels: () => [channel("desk")] as never, mayManage: () => true }, everyone: () => PEOPLE,
    accounts: { of: () => mine([{ id: "desk", asked: true }]), linkedOn: () => ["lia"], ...more },
  });

  it("come whole for the reader and for who is open, and only as how many for the others", async () => {
    const all = await whole(deps), closed = await whole(deps, []), lia = await whole(deps, [at("lia")]);
    const counts = (view: typeof all, id: string) => view.nodes.find((node) => node.id === at(id))!.counts;
    expect([counts(closed, "lia"), counts(closed, "gina"), counts(closed, "ana"), counts(lia, "lia"), counts(all, "lia")]).toEqual([{ "person-channel": 2 }, { "person-channel": 1 }, undefined, undefined, undefined]);
    expect(closed.nodes.filter((node) => node.has)).toEqual([]);
    expect(studioViewSchema.parse(closed)).toEqual(closed);
    expect(closed.items.map(({ holder }) => holder)).toEqual([at("ana"), at("ana")]);
    expect(lia.items.filter(({ holder }) => holder === at("lia"))).toEqual(all.items.filter(({ holder }) => holder === at("lia")));
    expect(all.nodes.find((node) => node.id === at("lia"))!.can).toEqual([]);
    expect(all.nodes[0]!.can).toContainEqual({ op: "invite_to_channel", allowed: true });
  });

  it("answer for someone the reader does not see as for nobody", async () => {
    expect(await whole(deps, [at("lia")], [])).toEqual(await whole(deps, ["person:nobody"], []));
  });

  it("are missing, with the rest told, while the channels are shut or fail", async () => {
    for (const broken of [() => null, () => deps({ linkedOn: () => { throw new Error("shut"); } })]) {
      const view = await whole(broken);
      expect([view.unavailable, view.items, view.nodes.some((node) => node.id === at("lia"))]).toEqual([["person-channel"], [], true]);
    }
    expect((await whole(undefined)).unavailable).toEqual([]);
  });
});
