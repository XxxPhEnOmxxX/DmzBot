import { describe, expect, it } from "vitest";

import type { LinkEnd } from "../../shared/agent-link.ts";
import { factsOf, linkRecord, world } from "./fixtures.ts";
import { controls, coveringLink, grants, isGoverned, linkStatus, onlyNarrows } from "./policy.ts";

const person = (id: string): LinkEnd => ({ kind: "person", id });
const bot = (id: string): LinkEnd => ({ kind: "bot", id });
const group = (id: string, scope: "people" | "bots-coordinator" | "bots-all" = "people"): LinkEnd => ({ kind: "group", id, scope });
const external: LinkEnd = { kind: "external", id: "erp" };
const facts = factsOf(world());

describe("who grants: the owner of who answers", () => {
  it.each([
    ["a person's agents, only that person", "bruno", person("ana"), person("bruno"), true],
    ["not an admin in their place", "adm", person("ana"), person("bruno"), false],
    ["a personal bot, its person", "bruno", person("ana"), bot("bruno-bot"), true],
    ["not who manages bots", "gina", person("ana"), bot("bruno-bot"), false],
    ["a shared bot, who manages it", "gina", person("ana"), bot("billing"), true],
    ["not who only asks", "ana", person("ana"), bot("billing"), false],
    ["a group at either scope, who leads it", "sam", group("finance", "bots-all"), group("sales", "bots-coordinator"), true],
    ["not the lead of the asking group", "gina", group("finance"), group("sales"), false],
    ["an outside agent: who manages the asking bot", "gina", bot("billing"), external, true],
    ["an outside agent is never granted to a person's agents", "gina", person("ana"), external, false],
    ["an outside agent asking: the owner of who answers", "bruno", external, person("bruno"), true],
  ])("%s", (_name, actor, from, to, expected) => {
    expect(grants(facts, actor, from, to)).toBe(expected);
  });

  it("lets each side speak for its own end", () => {
    expect(controls(facts, "ana", person("ana"))).toBe(true);
    expect(controls(facts, "ana", bot("ana-bot"))).toBe(true);
    expect(controls(facts, "ana", person("bruno"))).toBe(false);
    expect(controls(facts, "sam", group("sales"))).toBe(true);
    expect(controls(facts, "gina", external)).toBe(true);
  });
});

describe("what the installation setting governs (Q779)", () => {
  it.each([
    ["two people's agents", person("ana"), person("bruno"), true],
    ["a person and another's personal bot", person("ana"), bot("bruno-bot"), true],
    ["two groups, whichever is in", group("sales", "bots-all"), group("finance"), true],
    ["a person's own agents", person("ana"), bot("ana-bot"), false],
    ["a person and a shared bot", person("ana"), bot("billing"), false],
    ["a group's people and a bot", group("sales"), bot("billing"), false],
  ])("%s", (_name, from, to, expected) => {
    expect(isGoverned(facts, from, to)).toBe(expected);
  });
});

describe("how a link stands now", () => {
  const status = (over = {}, at = world(), policy: "owners" | "admin" | "nobody" = "owners", now = 100) =>
    linkStatus(linkRecord(over), factsOf(at), policy, now);

  it("is active when granted and nothing stops it", () => {
    expect(status()).toEqual({ status: "active" });
  });

  it("waits for the grant", () => {
    expect(status({ state: "pending", grantedBy: null, grantedAt: null })).toEqual({ status: "pending", reason: "awaiting-grant" });
  });

  it("ends, and expires at its date", () => {
    expect(status({ state: "ended", endedAt: 5 })).toEqual({ status: "ended" });
    expect(status({ expiresAt: 100 })).toEqual({ status: "expired" });
    expect(status({ expiresAt: 101 })).toEqual({ status: "active" });
  });

  it("follows the setting: needs the admin, or nobody", () => {
    expect(status({}, world(), "admin")).toEqual({ status: "pending", reason: "awaiting-admin" });
    expect(status({ adminBy: "adm", adminAt: 2 }, world(), "admin")).toEqual({ status: "active" });
    expect(status({}, world(), "nobody")).toEqual({ status: "paused", reason: "policy" });
    expect(status({ to: bot("billing"), grantedBy: "gina" }, world(), "nobody")).toEqual({ status: "active" });
    expect(status({ from: group("sales"), to: group("finance"), grantedBy: "gina" }, world(), "nobody")).toEqual({ status: "paused", reason: "policy" });
  });

  it("stays paused while either side holds its pause", () => {
    expect(status({ fromPausedBy: "ana" })).toEqual({ status: "paused", reason: "paused" });
    expect(status({ toPausedBy: "bruno" })).toEqual({ status: "paused", reason: "paused" });
  });

  it("pauses when who granted is disabled, lost the bot or lost what was released, and comes back", () => {
    const at = world();
    at.inactive.add("bruno");
    expect(status({}, at)).toEqual({ status: "paused", reason: "grantor" });
    at.inactive.clear();
    expect(status({}, at)).toEqual({ status: "active" });
    at.managers.delete("gina");
    expect(status({ to: bot("billing"), grantedBy: "gina" }, at)).toEqual({ status: "paused", reason: "grantor" });
    at.notHeld.add("bruno:calendar");
    expect(status({ mode: "granted", released: { sources: ["calendar"] } }, at)).toEqual({ status: "paused", reason: "grantor" });
  });

  it("is idle while a group's bots have no coordinator (Q791), unless all of them are in", () => {
    const at = world();
    at.coordinated.delete("finance");
    const to = (scope: "bots-coordinator" | "bots-all") => status({ to: group("finance", scope), grantedBy: "gina" }, at);
    expect(to("bots-coordinator")).toEqual({ status: "paused", reason: "no-coordinator" });
    expect(to("bots-all")).toEqual({ status: "active" });
  });
});

describe("narrowing", () => {
  const base = linkRecord({ mode: "granted", can: ["ask", "work"], released: { sources: ["calendar"], classes: ["write"], files: true }, maxRounds: 5, expiresAt: 1000 });
  it.each([
    ["fewer abilities", { can: ["ask"] }, true],
    ["a new ability", { can: ["ask", "work", "notify"] }, false],
    ["less released", { released: {} }, true],
    ["a new source", { released: { sources: ["calendar", "memory"] } }, false],
    ["a new class", { released: { classes: ["write", "delete"] } }, false],
    ["fewer rounds", { maxRounds: 2 }, true],
    ["no round limit", { maxRounds: null }, false],
    ["an earlier date", { expiresAt: 500 }, true],
    ["no date", { expiresAt: null }, false],
    ["another mode", { mode: "requester" as const, released: {} }, false],
  ])("%s", (_name, next, expected) => {
    expect(onlyNarrows(base, { ...base, ...next } as typeof base)).toBe(expected);
  });
});

describe("the link that covers a request", () => {
  const ask = { from: person("ana"), to: person("bruno"), ability: "ask" as const };
  const covering = (request = ask, context = {}, links = [linkRecord()]) => coveringLink(links, request, facts, "owners", 100, context);

  it("is the active one between exactly these ends, for what it allows", () => {
    expect(covering()?.id).toBe("l1");
    expect(covering({ ...ask, from: person("bruno"), to: person("ana") })).toBeNull();
    expect(covering({ ...ask, ability: "work" as never })).toBeNull();
    expect(covering(ask, {}, [linkRecord({ toPausedBy: "bruno" })])).toBeNull();
  });

  it("is not passed on: a turn answering a link reaches nobody through one", () => {
    expect(covering(ask, { servingLink: true })).toBeNull();
  });
});

describe("a group's people as an end", () => {
  const facts = factsOf(world());
  const salesPeople: LinkEnd = { kind: "group", id: "sales", scope: "people" };

  it("is under the installation's setting when it asks a person's own agent, not when it asks a shared bot", () => {
    expect(isGoverned(facts, salesPeople, { kind: "person", id: "bruno" })).toBe(true);
    expect(isGoverned(facts, salesPeople, { kind: "bot", id: "bruno-bot" })).toBe(true);
    expect(isGoverned(facts, salesPeople, { kind: "bot", id: "billing" })).toBe(false);
    expect(isGoverned(facts, { kind: "group", id: "sales", scope: "bots-all" }, { kind: "person", id: "bruno" })).toBe(false);
  });

  it("stops while the group is archived", () => {
    const at = world();
    const link = linkRecord({ from: salesPeople, to: { kind: "bot", id: "billing" }, grantedBy: "gina" });
    expect(linkStatus(link, factsOf(at), "owners", 100)).toEqual({ status: "active" });
    at.archived.add("sales");
    expect(linkStatus(link, factsOf(at), "owners", 100)).toEqual({ status: "paused", reason: "no-group" });
  });
});
