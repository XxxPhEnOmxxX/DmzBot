// The link of the administration (2026-12-27-88, T12; ADR 0038): who makes it, who reads it and who may act on it.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { linkReader, type AgentLink, type LinkEnd } from "../../shared/agent-link.ts";
import { agentLinkStore } from "../identity/agent-links.ts";
import { openIdentityDb } from "../identity/db.ts";
import { factsOf, linkRecord, world, type World } from "./fixtures.ts";
import { agentLinks } from "./links.ts";
import { newlyPaused } from "./pauses.ts";
import { linkStatus } from "./policy.ts";
import { linkViews, readsExchange, requestReader, webActions, type LinkViewDeps } from "./view.ts";

let dir: string;
let db: DatabaseSync;
let at: World;
let ids: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-link-adm-"));
  db = openIdentityDb(dir);
  for (const id of ["ana", "bruno", "gina", "sam", "adm", "adm2"]) {
    db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', 'member', 'active', 0, 0)").run(id, `${id}@example.test`);
  }
  at = world();
  at.admins.add("adm2");
  at.managers.add("adm2");
  ids = 0;
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const store = () => agentLinkStore(db);
const service = () => agentLinks({ store: store(), facts: factsOf(at), now: () => 100, newId: () => `l${++ids}` });
const groupEnd = (id: string): LinkEnd => ({ kind: "group", id, scope: "bots-coordinator" });
const person = (id: string): LinkEnd => ({ kind: "person", id });
const bot = (id: string): LinkEnd => ({ kind: "bot", id });
const make = (actor: string, from: LinkEnd, to: LinkEnd, over: object = {}) => service().request(actor, { from, to, can: ["ask"], administration: true, ...over });
const made = (from: LinkEnd = person("ana"), to: LinkEnd = person("bruno"), over: object = {}): AgentLink => {
  const result = make("adm", from, to, over);
  if (!result.ok) throw new Error(result.reason);
  return result.link;
};
const standing = (link: AgentLink, policy: "owners" | "admin" | "nobody" = "owners") => linkStatus(store().get(link.id)!, factsOf(at), policy, 100);

describe("who makes a link of the administration", () => {
  it("holds at once between two people's agents, read by the owner of who answers and never by who made it", () => {
    const link = made();
    expect(link).toMatchObject({ origin: "administration", madeBy: "adm", readerId: "bruno", state: "active", released: {}, mode: "requester" });
    expect(linkReader(link)).toBe("bruno");
    expect(standing(link)).toEqual({ status: "active" });
    expect(standing(link, "admin")).toEqual({ status: "active" });
  });

  it("is read by the person, too, when a shared bot asks them", () => {
    expect(made(bot("billing"), person("bruno"))).toMatchObject({ origin: "administration", readerId: "bruno" });
  });

  it("is an ordinary link when who administers answers for who is asked", () => {
    expect(made(person("ana"), bot("billing"))).toMatchObject({ origin: "agreed", madeBy: null, grantedBy: "adm" });
  });

  it("is made only by who administers, and only when asked for as such", () => {
    expect(make("sam", person("ana"), person("bruno"))).toEqual({ ok: false, reason: "not-yours" });
    expect(make("gina", person("ana"), person("bruno"))).toEqual({ ok: false, reason: "not-yours" });
    expect(service().request("adm", { from: person("ana"), to: person("bruno"), can: ["ask"] })).toEqual({ ok: false, reason: "not-yours" });
  });

  it("releases nothing, keeps to what passes between two people's agents, and obeys the setting", () => {
    expect(make("adm", person("ana"), person("bruno"), { can: ["work"] })).toEqual({ ok: false, reason: "personal-only" });
    expect(make("adm", bot("billing"), person("bruno"), { mode: "granted", released: { sources: ["mail"] } })).toEqual({ ok: false, reason: "administration" });
    service().setPolicy("adm", "nobody");
    expect(make("adm", person("ana"), person("bruno"))).toEqual({ ok: false, reason: "policy" });
  });

  it("is read, when a group is asked, by who answers for it or for the group above, fixed when it is made", () => {
    at.leads = new Map([["finance", "gina"]]);
    at.parents.set("sales", "finance");
    expect(made(groupEnd("finance"), groupEnd("sales"))).toMatchObject({ origin: "administration", readerId: "gina" });
  });

  it("refuses a group nobody answers for, and is an ordinary link when who administers answers for it", () => {
    at.leads = new Map([["finance", "gina"]]);
    expect(make("adm", groupEnd("finance"), groupEnd("sales"))).toEqual({ ok: false, reason: "no-reader" });
    at.leads.set("sales", "adm");
    expect(made(groupEnd("finance"), groupEnd("sales"))).toMatchObject({ origin: "agreed", grantedBy: "adm" });
  });

  it("takes a group as who is asked only from another group's bots", () => {
    expect(make("adm", bot("billing"), groupEnd("sales"))).toEqual({ ok: false, reason: "not-yours" });
  });
});

describe("a group asked by a link of the administration", () => {
  const link = () => { at.leads = new Map([["finance", "gina"], ["sales", "sam"]]); return made(groupEnd("finance"), groupEnd("sales")); };

  it("pauses when who reads it stops answering for the group, and another takes over as its reader", () => {
    const { id } = link();
    at.leads.set("sales", "bruno");
    expect(standing({ id } as AgentLink)).toEqual({ status: "paused", reason: "grantor" });
    expect(service().accept("sam", id)).toEqual({ ok: false, reason: "administration" });
    expect(service().accept("adm2", id)).toMatchObject({ ok: true, link: { readerId: "bruno", madeBy: "adm2" } });
    expect(standing({ id } as AgentLink)).toEqual({ status: "active" });
  });

  // Never who made it, whoever takes it over later.
  it("has nobody to take it over while only who made it answers for the group", () => {
    const { id } = link();
    at.leads.set("sales", "adm");
    expect(service().accept("adm2", id)).toEqual({ ok: false, reason: "no-reader" });
    expect(store().get(id)!.readerId).toBe("sam");
  });

  it("shows who only administers it nothing of what passed, even one the permission lets lead the group", () => {
    const one = link();
    const facts = { ...factsOf(at), leadsGroup: (who: string, group: string) => who === "adm2" || factsOf(at).leadsGroup(who, group) };
    const view = linkViews([one], "adm2", { ...viewDeps, facts })[0]!;
    for (const key of ["conversation", "refusals", "running", "lastUsedAt", "history", "exchange"] as const) expect(view[key]).toBeUndefined();
    expect(requestReader(one, "adm2", facts)).toBeNull();
    expect(readsExchange(one, "adm2", facts)).toBe(false);
  });
});

describe("what may be done to it afterwards", () => {
  it("refuses the owner every way out of it, and takes it from who administers", () => {
    const { id } = made();
    for (const owner of ["bruno", "ana"]) {
      expect(service().pause(owner, id)).toEqual({ ok: false, reason: "administration" });
      expect(service().end(owner, id)).toEqual({ ok: false, reason: "administration" });
      expect(service().change(owner, id, { can: ["notify"] })).toEqual({ ok: false, reason: "administration" });
      expect(service().accept(owner, id)).toEqual({ ok: false, reason: "administration" });
    }
    expect(service().pause("adm2", id)).toMatchObject({ ok: true });
    expect(standing({ id } as AgentLink)).toEqual({ status: "paused", reason: "paused" });
    expect(service().resume("bruno", id)).toEqual({ ok: false, reason: "administration" });
    expect(service().resume("adm", id)).toMatchObject({ ok: true, link: { fromPausedBy: null, toPausedBy: null } });
    expect(service().change("adm2", id, { can: ["ask", "notify"] })).toMatchObject({ ok: true, link: { origin: "administration", madeBy: "adm2", readerId: "bruno" } });
    expect(service().change("adm", id, { mode: "granted", released: { sources: ["mail"] } })).toEqual({ ok: false, reason: "administration" });
    expect(service().end("adm", id)).toMatchObject({ ok: true, link: { state: "ended" } });
  });

  it("pauses when who made it loses the permission, is told once, and another administrator takes it over", () => {
    const link = made();
    at.admins.delete("adm");
    expect(standing(link)).toEqual({ status: "paused", reason: "grantor" });
    expect(newlyPaused(store(), factsOf(at), 100).map(({ grantor }) => grantor)).toEqual(["adm"]);
    expect(service().accept("bruno", link.id)).toEqual({ ok: false, reason: "administration" });
    expect(service().accept("adm2", link.id)).toMatchObject({ ok: true, link: { origin: "administration", madeBy: "adm2", readerId: "bruno" } });
    expect(standing(link)).toEqual({ status: "active" });
  });

  // The confirmation on the screen says the pause stays (AgentLinksList).
  it("is taken over without lifting a pause put by hand", () => {
    const link = made();
    expect(service().pause("adm2", link.id)).toMatchObject({ ok: true });
    at.admins.delete("adm");
    expect(service().accept("adm2", link.id)).toMatchObject({ ok: true, link: { toPausedBy: "adm2" } });
    expect(standing(link)).toEqual({ status: "paused", reason: "paused" });
  });
});

const viewDeps: Omit<LinkViewDeps, "facts"> = {
  policy: "owners", rounds: 4, now: 100, nameOfPerson: (id) => id, botName: (id) => id, groupName: (id) => id,
  conversation: () => ({ botId: "bruno-bot", threadId: "t-link", lastAt: 90 }),
  refusals: () => ({ count: 2, lastAt: 80, tool: "Bash" }),
  running: () => ({ count: 1, since: 90 }),
};
const seen = (viewer: string, link: AgentLink) => linkViews([link], viewer, { ...viewDeps, facts: factsOf(at) })[0];
const administered = (over: Partial<AgentLink> = {}) => linkRecord({ origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm", adminBy: "adm", ...over });

describe("what is offered on it", () => {
  // Those the web offers actions to on an agreed link: who answers for a group and who manages a shared bot (U4).
  it("offers nothing to who answers for a group of it, or manages the shared bot asked by it", () => {
    at.leads = new Map([["finance", "gina"], ["sales", "sam"]]);
    const between = made(groupEnd("finance"), groupEnd("sales"));
    const asked: AgentLink = { ...between, id: "l9", from: person("ana"), to: bot("billing") };
    for (const [link, viewers] of [[between, ["sam", "gina"]], [asked, ["gina"]]] as const) {
      for (const viewer of viewers) {
        expect(webActions({ ...link, origin: "agreed" }, viewer, factsOf(at), "owners"), `agreed ${link.id} ${viewer}`).not.toEqual([]);
        expect(webActions(link, viewer, factsOf(at), "owners"), `${link.id} ${viewer}`).toEqual([]);
      }
      expect(webActions(link, "adm2", factsOf(at), "owners")).toEqual(["limit", "pause", "end"]);
    }
  });
});

describe("what is seen of it", () => {
  it("shows who administers that it exists and its terms, never its conversation, refusals, use or requests", () => {
    const view = seen("adm", administered())!;
    expect(view.can).toEqual(["ask"]);
    for (const key of ["conversation", "refusals", "running", "lastUsedAt", "history", "exchange"] as const) expect(view[key]).toBeUndefined();
    expect(requestReader(administered(), "adm", factsOf(at))).toBeNull();
    expect(requestReader(administered({ from: bot("billing") }), "adm", factsOf(at))).toBeNull();
  });

  it("gives the reader what they read of any link, and still nothing to do on it", () => {
    expect(seen("bruno", administered())).toMatchObject({ conversation: { threadId: "t-link" }, refusals: { tool: "Bash" }, history: true });
    expect(webActions(administered(), "bruno", factsOf(at), "owners")).toEqual([]);
    expect(webActions(administered(), "adm", factsOf(at), "owners")).toEqual(["limit", "pause", "end"]);
    expect(webActions(administered({ toPausedBy: "adm" }), "adm2", factsOf(at), "owners")).toEqual(["limit", "resume", "end"]);
  });
});
