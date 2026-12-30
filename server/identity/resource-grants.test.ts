import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import { appResource, botTarget, groupTarget, mcpResource, type GrantTarget, type ResourceGrantChange, type ResourceKey } from "../../shared/resource-grants.ts";
import { readAudit, verifyAudit } from "./audit.ts";
import { openIdentityDb, withTransaction } from "./db.ts";
import { createResourceGrants } from "./resource-grants.ts";
import { temporaryIdentity } from "./test-fixtures.ts";

const closes: (() => void)[] = [];
afterEach(() => {
  for (const close of closes.splice(0)) close();
  vi.restoreAllMocks();
});

const erp = mcpResource("erp");
const mail = appResource("gmail");

function store() {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  return { db, grants: createResourceGrants(db, () => 42) };
}

describe("resource grants", () => {
  it("says no while nothing was granted", () => {
    const { grants } = store();
    expect(grants.granted("b1", erp)).toBe(false);
    expect(grants.list()).toEqual([]);
  });

  it("reaches with 'all' a bot that did not exist when it was granted", () => {
    const { grants } = store();
    expect(grants.grant(erp, "all", "p1")).toBe(true);
    expect(grants.granted("born-later", erp)).toBe(true);
    expect(grants.granted("born-later", mail)).toBe(false);
  });

  it("reaches only the bot it names", () => {
    const { grants } = store();
    grants.grant(erp, botTarget("b1"), "p1");
    expect(grants.granted("b1", erp)).toBe(true);
    expect(grants.granted("b2", erp)).toBe(false);
    expect(grants.list(erp)).toEqual([{ resource: erp, target: "bot:b1", grantedBy: "p1", grantedAt: 42 }]);
  });

  it("is repeatable, and writes one line per real change", () => {
    const { db, grants } = store();
    expect(grants.grant(erp, "all", "p1")).toBe(true);
    expect(grants.grant(erp, "all", "p2")).toBe(false);
    expect(grants.revoke(erp, "all", "p2")).toBe("revoked");
    expect(grants.revoke(erp, "all", "p2")).toBe("not-granted");
    expect(grants.granted("b1", erp)).toBe(false);
    expect(readAudit(db, { type: "agents" }).events.map((line) => [line.event, line.actor])).toEqual([
      ["agents.resource-revoked", "p2"],
      ["agents.resource-granted", "p1"],
    ]);
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 2 });
  });

  it("does not pass off as a success a bot removal that 'all' overrides", () => {
    const { grants } = store();
    grants.grant(erp, "all", "p1");
    expect(grants.revoke(erp, botTarget("b1"), "p1")).toBe("still-granted-by-all");
    grants.grant(erp, botTarget("b1"), "p1");
    expect(grants.revoke(erp, botTarget("b1"), "p1")).toBe("still-granted-by-all");
    expect(grants.list(erp).map((grant) => grant.target)).toEqual(["all"]);
    expect(grants.granted("b1", erp)).toBe(true);
  });

  it("records the resource and whom it is for, with the bot's name when the caller has it", () => {
    const { db, grants } = store();
    grants.grant(erp, "all", "p1");
    grants.grant(mail, botTarget("b1"), "p1", { botName: () => "Billing" });
    grants.grant(erp, botTarget("b2"), "p1");
    expect(readAudit(db, {}).events.map((line) => [line.target, line.details])).toEqual([
      ["b2", { resource: "erp", scope: "bot", bot: "b2" }],
      ["b1", { resource: "gmail", scope: "bot", bot: "Billing" }],
      [null, { resource: "erp", scope: "all" }],
    ]);
  });

  it("replaces the whole choice for one resource", () => {
    const { db, grants } = store();
    grants.grant(erp, "all", "p1");
    grants.grant(mail, "all", "p1");
    grants.setTargets(erp, [botTarget("b1"), botTarget("b2"), botTarget("b1")], "p1");
    expect(grants.list(erp).map((grant) => grant.target)).toEqual(["bot:b1", "bot:b2"]);
    expect(grants.granted("b3", erp)).toBe(false);
    grants.setTargets(erp, [], "p1");
    expect(grants.granted("b1", erp)).toBe(false);
    expect(grants.granted("b1", mail)).toBe(true);
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 7 });
  });

  it("forgets a removed resource, so one made again with the same name inherits nothing", () => {
    const { grants } = store();
    grants.grant(erp, "all", "p1");
    grants.grant(erp, botTarget("b1"), "p1");
    grants.grant(mail, "all", "p1");
    grants.forgetResource(erp, "p1");
    expect(grants.list().map((grant) => grant.resource)).toEqual([mail]);
    expect(grants.granted("b1", erp)).toBe(false);
  });

  it("forgets a deleted bot and keeps what is for all", () => {
    const { grants } = store();
    grants.grant(erp, botTarget("b1"), "p1");
    grants.grant(mail, "all", "p1");
    grants.grant(mail, botTarget("b2"), "p1");
    grants.forgetBot("b1", "p1");
    expect(grants.list().map((grant) => grant.target)).toEqual(["all", "bot:b2"]);
    expect(grants.granted("b1", mail)).toBe(true);
    expect(grants.granted("b1", erp)).toBe(false);
  });

  it("refuses a key or a target it does not know, and reads them as no", () => {
    const { grants } = store();
    for (const bad of ["erp", "mcp:", "vault:x", ""]) {
      expect(() => grants.grant(bad as ResourceKey, "all", "p1"), bad).toThrow(/resource/);
      expect(grants.granted("b1", bad as ResourceKey), bad).toBe(false);
    }
    expect(() => grants.grant(erp, "bot:" as never, "p1")).toThrow(/target/);
    expect(() => grants.setTargets(erp, ["unit:g" as never], "p1")).toThrow(/target/);
  });

  it("reads as no when the database cannot be read", () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-grants-"));
    closes.push(() => rmSync(dir, { recursive: true, force: true }));
    const db = openIdentityDb(dir);
    const grants = createResourceGrants(db);
    grants.grant(erp, "all", "p1");
    db.close();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(grants.granted("b1", erp)).toBe(false);
    expect(log).toHaveBeenCalled();
  });

  it("tells subscribers only what is already committed", () => {
    const { db, grants } = store();
    const seen: [ResourceGrantChange[], boolean][] = [];
    const stop = grants.subscribe((changes) => seen.push([changes, db.isTransaction]));
    grants.grant(erp, botTarget("b1"), "p1");
    grants.setTargets(erp, ["all"], "p1");
    grants.forgetResource(erp, "p1");
    grants.grant(mail, botTarget("b1"), "p1");
    grants.forgetBot("b1", "p1");
    grants.forgetBot("b1", "p1");
    stop();
    grants.grant(mail, "all", "p1");
    expect(seen.map(([, inside]) => inside)).toEqual([false, false, false, false, false]);
    expect(seen.map(([changes]) => changes.map((c) => `${c.change} ${c.resource} ${c.target} ${c.reason}`))).toEqual([
      ["granted mcp:erp bot:b1 set"],
      ["revoked mcp:erp bot:b1 set", "granted mcp:erp all set"],
      ["revoked mcp:erp all resource-removed"],
      ["granted app:gmail bot:b1 set"],
      ["revoked app:gmail bot:b1 bot-removed"],
    ]);
  });

  it("refuses to write inside someone else's transaction, where the news could be of a change undone", () => {
    const { db, grants } = store();
    expect(() => withTransaction(db, () => grants.grant(erp, "all", "p1"))).toThrow(/transaction/);
    expect(grants.granted("b1", erp)).toBe(false);
  });

  it("keeps the write and the other subscribers when one of them throws", () => {
    const { grants } = store();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const second = vi.fn();
    grants.subscribe(() => { throw new Error("boom"); });
    grants.subscribe(second);
    expect(grants.grant(erp, "all", "p1")).toBe(true);
    expect(second).toHaveBeenCalledOnce();
    expect(grants.granted("b1", erp)).toBe(true);
  });

  it("changes nothing when the line of the audit cannot be written", () => {
    const { db, grants } = store();
    const listener = vi.fn();
    grants.subscribe(listener);
    db.exec("ALTER TABLE audit RENAME TO audit_away");
    expect(() => grants.grant(erp, "all", "p1")).toThrow();
    expect(grants.granted("b1", erp)).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("a resource released to a group", () => {
  // child is inside parent; sibling is beside child.
  const lines: Record<string, string[]> = { inParent: ["parent"], inChild: ["child", "parent"], inSibling: ["sibling", "parent"], loose: [] };
  function grouped() {
    const { db, grants } = store();
    const at = { ...lines };
    let broken = false;
    grants.readGroupsWith({
      botIds: () => Object.keys(at),
      lineOf: (botId) => { if (broken) throw new Error("org unreadable"); return at[botId] ?? []; },
      nameOf: (id) => `Group ${id}`,
    });
    const heard: ResourceGrantChange[] = [];
    grants.subscribe((changes) => heard.push(...changes));
    return { db, grants, at, heard, break: () => { broken = true; } };
  }
  const has = (grants: ReturnType<typeof grouped>["grants"]) => Object.keys(lines).filter((bot) => grants.granted(bot, erp));
  const perBot = (heard: ResourceGrantChange[]) => heard.filter((one) => one.target.startsWith("bot:")).map((one) => `${one.change} ${one.target} ${one.reason}`);

  it("reaches the group's bots and those of the groups below, not the one beside or above", () => {
    const { grants } = grouped();
    grants.grant(erp, groupTarget("child"), "p1");
    expect(has(grants)).toEqual(["inChild"]);
    grants.setTargets(erp, [groupTarget("parent")], "p1");
    expect(has(grants)).toEqual(["inParent", "inChild", "inSibling"]);
  });

  it("is no where the groups cannot be read, and leaves what every bot or one bot has", () => {
    const world = grouped();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    world.grants.grant(erp, groupTarget("parent"), "p1");
    world.grants.grant(erp, botTarget("loose"), "p1");
    world.break();
    expect(has(world.grants)).toEqual(["loose"]);
  });

  it("answers for many bots at once what it answers one by one, for every way of releasing", () => {
    const world = grouped(), { grants } = world, none = mcpResource("nobody"), odd = "erp" as ResourceKey;
    const ways: Record<string, GrantTarget[]> = { nobody: [], all: ["all"], parent: [groupTarget("parent")], child: [groupTarget("child")], gone: [groupTarget("gone")], bot: [botTarget("loose")], mixed: [groupTarget("child"), botTarget("inSibling")] };
    const both = (ask: ReturnType<typeof grants.atOnce>) => {
      const seen: string[] = [];
      for (const bot of [...Object.keys(lines), "unknown", ""]) for (const resource of [erp, mail, none, odd]) {
        expect(ask(bot, resource), `${bot} ${resource}`).toBe(grants.granted(bot, resource));
        if (ask(bot, resource)) seen.push(bot);
      }
      return seen;
    };
    const reached = Object.entries(ways).map(([way, targets]) => { grants.setTargets(erp, targets, "p1"); return [way, both(grants.atOnce())]; });
    expect(Object.fromEntries(reached)).toEqual({
      nobody: [], all: ["inParent", "inChild", "inSibling", "loose", "unknown"], parent: ["inParent", "inChild", "inSibling"], child: ["inChild"], gone: [], bot: ["loose"], mixed: ["inChild", "inSibling"],
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    grants.setTargets(erp, [groupTarget("parent"), botTarget("loose")], "p1");
    world.break();
    expect(both(grants.atOnce())).toEqual(["loose"]);
  });

  it("says no to every bot at once when the releases cannot be read, whatever was asked before", () => {
    const { db, grants } = grouped();
    grants.grant(erp, "all", "p1");
    expect(grants.atOnce()("loose", erp)).toBe(true);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(db, "prepare").mockImplementation(() => { throw new Error("disk"); });
    expect(grants.atOnce()("loose", erp)).toBe(false);
  });

  it("tells each bot that gets it or loses it, beside the group's own line", () => {
    const { db, grants, heard } = grouped();
    grants.grant(erp, groupTarget("child"), "p1");
    expect(perBot(heard)).toEqual(["granted bot:inChild set"]);
    heard.length = 0;
    grants.forgetResource(erp, "p1");
    expect(perBot(heard)).toEqual(["revoked bot:inChild resource-removed"]);
    expect(readAudit(db, { type: "agents" }).events.map((line) => [line.event, line.details])).toContainEqual(
      ["agents.resource-granted", expect.objectContaining({ scope: "group", group: "Group child" })]);
    expect(readAudit(db, { type: "agents" }).events).toHaveLength(2);
  });

  it("tells what a bot lost and got when it changed group, or its group moved, with no grant written", () => {
    const { db, grants, at, heard } = grouped();
    grants.grant(erp, groupTarget("child"), "p1");
    grants.settle();
    heard.length = 0;
    at.inChild = ["sibling", "parent"];
    at.inSibling = ["child", "parent"];
    grants.settle();
    expect(perBot(heard).sort()).toEqual(["granted bot:inSibling set", "revoked bot:inChild set"]);
    heard.length = 0;
    grants.settle();
    expect(heard).toEqual([]);
    expect(readAudit(db, { type: "agents" }).events).toHaveLength(1);
  });

  it("says nothing of a bot that keeps it another way, nor of one deleted", () => {
    const { grants, at, heard } = grouped();
    grants.grant(erp, groupTarget("parent"), "p1");
    grants.grant(erp, botTarget("inChild"), "p1");
    heard.length = 0;
    at.inChild = [];
    delete at.inSibling;
    grants.settle();
    expect(perBot(heard)).toEqual([]);
  });

  it("forgets the releases of an archived group", () => {
    const { grants } = grouped();
    grants.grant(erp, groupTarget("child"), "p1");
    grants.grant(mail, groupTarget("parent"), "p1");
    grants.forgetGroup("child", "system");
    expect(grants.list().map((grant) => grant.target)).toEqual(["group:parent"]);
    expect(grants.groups()).toEqual(["parent"]);
  });

  it("names what entering a group would bring a bot: only what it has no other way", () => {
    const { grants } = grouped();
    grants.grant(erp, groupTarget("parent"), "p1");
    grants.grant(mail, groupTarget("child"), "p1");
    grants.grant(appResource("slack"), "all", "p1");
    grants.grant(appResource("slack"), groupTarget("child"), "p1");
    expect(grants.gains("loose", [], ["child", "parent"])).toEqual([mail, erp]);
    expect(grants.gains("inParent", ["parent"], ["child", "parent"])).toEqual([mail]);
    expect(grants.gains("inChild", ["child", "parent"], [])).toEqual([]);
  });

  it("names what leaving a group would take from a bot: only what it keeps no other way", () => {
    const { grants } = grouped();
    grants.grant(erp, groupTarget("parent"), "p1");
    grants.grant(mail, groupTarget("child"), "p1");
    grants.grant(appResource("slack"), "all", "p1");
    grants.grant(appResource("slack"), groupTarget("child"), "p1");
    expect(grants.losses("inChild", ["child", "parent"], [])).toEqual([mail, erp]);
    expect(grants.losses("inChild", ["child", "parent"], ["parent"])).toEqual([mail]);
    expect(grants.losses("loose", [], ["child", "parent"])).toEqual([]);
    grants.grant(mail, botTarget("inChild"), "p1");
    expect(grants.losses("inChild", ["child", "parent"], [])).toEqual([erp]);
  });
});

describe("resource_grants, schema 7", () => {
  it("is added empty to a file at schema 6", () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-grants-"));
    closes.push(() => rmSync(dir, { recursive: true, force: true }));
    const old = openIdentityDb(dir);
    old.exec("DROP TABLE resource_grants; PRAGMA user_version = 6");
    old.close();
    const db: DatabaseSync = openIdentityDb(dir);
    closes.unshift(() => db.close());
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 20 });
    expect(createResourceGrants(db).list()).toEqual([]);
  });
});
