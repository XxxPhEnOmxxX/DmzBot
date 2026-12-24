import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { EVERYDAY_PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { personKeyOf } from "../person-key.ts";
import { createPeopleDirectory } from "./people-directory.ts";
import { createPerson, type Person } from "./people.ts";
import { createProfile } from "./profiles.ts";
import { temporaryIdentity } from "./test-fixtures.ts";
import { createTurnAuthority } from "./turn-authority.ts";

const ANA = "p_ana", DIEGO = "p_diego", CARLA = "p_carla";
const USE: ReadonlySet<Permission> = new Set(EVERYDAY_PERMISSIONS);

function authority(people: Record<string, Permission[] | null>, owners: Record<string, string | null> = {}) {
  return createTurnAuthority({
    permissionsOf: (key) => { const held = people[key]; return held ? new Set(held) : null; },
    ownerOf: (botId) => owners[botId] ?? null,
    useOnly: USE,
  });
}

describe("what a turn may do is what its person and its bot's owner both may", () => {
  it.each([
    { name: "both hold it", asker: ["publish.create"], owner: ["publish.create"], answer: { ok: true } },
    { name: "only the person lacks it", asker: ["rooms.create"], owner: ["publish.create"], answer: { ok: false, permission: "publish.create", reason: "actor-lacks" } },
    { name: "only the owner lacks it", asker: ["publish.create"], owner: ["rooms.create"], answer: { ok: false, permission: "publish.create", reason: "owner-lacks" } },
    { name: "neither holds it", asker: [], owner: [], answer: { ok: false, permission: "publish.create", reason: "actor-lacks" } },
  ] as const)("$name", ({ asker, owner, answer }) => {
    const turns = authority({ [ANA]: [...asker], [DIEGO]: [...owner] }, { bot: DIEGO });
    expect(turns.mayTurn({ botId: "bot", actor: ANA }, "publish.create")).toEqual(answer);
    expect(turns.effectivePermissions({ botId: "bot", actor: ANA }).has("publish.create")).toBe(answer.ok);
  });

  it("gives a bot nobody owns the catalog's permissions of use, and none of the administrative ones", () => {
    const turns = authority({ [CARLA]: ["bots.trust", "rooms.create", "publish.create"] });
    expect([...turns.effectivePermissions({ botId: "bot", actor: CARLA })].sort()).toEqual(["publish.create", "rooms.create"]);
    expect(turns.mayTurn({ botId: "bot", actor: CARLA }, "bots.trust")).toEqual({ ok: false, permission: "bots.trust", reason: "owner-lacks" });
  });

  it("gives nothing when the bot's owner is no longer active, and says that is why", () => {
    const turns = authority({ [ANA]: ["publish.create"], [DIEGO]: null }, { bot: DIEGO });
    expect(turns.effectivePermissions({ botId: "bot", actor: ANA }).size).toBe(0);
    expect(turns.mayTurn({ botId: "bot", actor: ANA }, "publish.create")).toEqual({ ok: false, permission: "publish.create", reason: "owner-inactive" });
    expect(turns.mayTurn({ botId: "bot", actor: ANA }, "chat")).toEqual({ ok: true });
  });

  it("lets a turn nobody asked for do only what chatting allows", () => {
    const turns = authority({ [DIEGO]: ["publish.create"] }, { bot: DIEGO });
    expect(turns.effectivePermissions({ botId: "bot" }).size).toBe(0);
    expect(turns.mayTurn({ botId: "bot" }, "publish.create")).toEqual({ ok: false, permission: "publish.create", reason: "no-actor" });
    expect(turns.mayTurn({ botId: "bot" }, "chat")).toEqual({ ok: true });
  });

  it("takes any one of several permissions, held by both", () => {
    const either = ["routines.create", "webhooks.create"] as const;
    expect(authority({ [ANA]: ["webhooks.create"], [DIEGO]: ["webhooks.create"] }, { bot: DIEGO }).mayTurn({ botId: "bot", actor: ANA }, either)).toEqual({ ok: true });
    expect(authority({ [ANA]: [], [DIEGO]: ["webhooks.create"] }, { bot: DIEGO }).mayTurn({ botId: "bot", actor: ANA }, either))
      .toEqual({ ok: false, permission: "routines.create", reason: "actor-lacks" });
    expect(authority({ [ANA]: ["webhooks.create"], [DIEGO]: ["routines.create"] }, { bot: DIEGO }).mayTurn({ botId: "bot", actor: ANA }, either), "each holds a different one")
      .toEqual({ ok: false, permission: "webhooks.create", reason: "owner-lacks" });
  });

  it("never grows along a chain of bots: each one is the person again, cut by its own owner", () => {
    const turns = authority(
      { [ANA]: ["publish.create"], [DIEGO]: ["publish.create", "rooms.create"], [CARLA]: ["publish.create", "rooms.create", "bots.trust"] },
      { first: ANA, second: DIEGO, third: CARLA },
    );
    for (const botId of ["first", "second", "third"]) expect([...turns.effectivePermissions({ botId, actor: ANA })], botId).toEqual(["publish.create"]);
    const narrowed = authority({ [CARLA]: ["publish.create", "rooms.create"], [ANA]: ["rooms.create"] }, { first: CARLA, second: ANA });
    expect([...narrowed.effectivePermissions({ botId: "second", actor: CARLA })]).toEqual(["rooms.create"]);
  });
});

describe("who a turn may edit a bot for", () => {
  const edits = (people: Record<string, Permission[] | null>, owners: Record<string, string | null>, capability: { botId: string; actor?: string } = { botId: "bot", actor: ANA }) =>
    authority(people, owners).mayEdit(capability, "target");
  const no = (reason: string) => ({ ok: false, permission: "bots.manage", reason });

  it("passes when the person and the owner of the bot that runs each own the target or manage bots", () => {
    expect(edits({ [ANA]: [] }, { bot: ANA, target: ANA })).toEqual({ ok: true });
    expect(edits({ [ANA]: ["bots.manage"], [DIEGO]: [] }, { bot: DIEGO, target: DIEGO })).toEqual({ ok: true });
    expect(edits({ [ANA]: [], [DIEGO]: ["bots.manage"] }, { bot: DIEGO, target: ANA })).toEqual({ ok: true });
    expect(edits({ [ANA]: ["bots.manage"], [DIEGO]: ["bots.manage"] }, { bot: DIEGO })).toEqual({ ok: true });
  });

  it("refuses when either of them does neither", () => {
    expect(edits({ [ANA]: [], [DIEGO]: ["bots.manage"] }, { bot: DIEGO, target: DIEGO })).toEqual(no("actor-lacks"));
    expect(edits({ [ANA]: [], [DIEGO]: [] }, { bot: DIEGO, target: ANA })).toEqual(no("owner-lacks"));
    expect(edits({ [ANA]: ["bots.manage"], [DIEGO]: [] }, { bot: DIEGO, target: CARLA })).toEqual(no("owner-lacks"));
    expect(edits({ [ANA]: [] }, { bot: ANA })).toEqual(no("actor-lacks"));
  });

  it("lets a bot nobody owns edit none, whoever asks", () => {
    for (const target of [ANA, null]) expect(edits({ [ANA]: ["bots.manage"] }, { target })).toEqual(no("owner-lacks"));
  });

  it("refuses a turn nobody asked for, and one whose person or bot's owner is gone", () => {
    expect(edits({ [ANA]: [] }, { bot: ANA, target: ANA }, { botId: "bot" })).toEqual(no("no-actor"));
    expect(edits({ [ANA]: null, [DIEGO]: ["bots.manage"] }, { bot: DIEGO, target: ANA })).toEqual(no("actor-lacks"));
    expect(edits({ [ANA]: ["bots.manage"], [DIEGO]: null }, { bot: DIEGO, target: DIEGO })).toEqual(no("owner-inactive"));
  });
});

describe("read from identity.db on every call", () => {
  let db: DatabaseSync;
  let close: () => void;
  let ana: Person, diego: Person;
  const add = (email: string, profileId: string | null, state: Person["state"] = "active") => createPerson(db, { email, profileId: profileId as string, name: "", state }, "cli");

  beforeEach(() => {
    ({ db, close } = temporaryIdentity());
    const publishers = createProfile(db, "cli", { name: "Publishers", permissions: ["publish.create"], requiresCode: false });
    ana = add("ana@acme.test", publishers.id);
    diego = add("diego@acme.test", publishers.id);
  });
  afterEach(() => close());

  const turns = () => {
    const people = createPeopleDirectory(db);
    return createTurnAuthority({ permissionsOf: people.permissionsOf, ownerOf: () => personKeyOf(diego.id), useOnly: USE });
  };
  const asAna = () => ({ botId: "bot", actor: personKeyOf(ana.id) });

  it("refuses the second call of a turn whose person lost the permission after the first, on the same capability", () => {
    const authority = turns(), capability = asAna();
    expect(authority.mayTurn(capability, "publish.create")).toEqual({ ok: true });
    db.prepare("DELETE FROM profile_permissions WHERE permission = 'publish.create'").run();
    expect(authority.mayTurn(capability, "publish.create")).toEqual({ ok: false, permission: "publish.create", reason: "actor-lacks" });
  });

  it("gives nothing to a person who is disabled, unknown or without a profile", () => {
    const authority = turns();
    expect(authority.effectivePermissions(asAna()).size).toBe(2);
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(ana.id);
    expect(authority.effectivePermissions(asAna()).size).toBe(0);
    db.prepare("UPDATE people SET state = 'active', profile_id = NULL WHERE id = ?").run(ana.id);
    expect(authority.effectivePermissions(asAna()).size).toBe(0);
    expect(authority.effectivePermissions({ botId: "bot", actor: personKeyOf("nobody") }).size).toBe(0);
  });

  it("says the owner is inactive once disabled in the middle of the turn", () => {
    const authority = turns();
    expect(authority.mayTurn(asAna(), "publish.create")).toEqual({ ok: true });
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(diego.id);
    expect(authority.mayTurn(asAna(), "publish.create")).toEqual({ ok: false, permission: "publish.create", reason: "owner-inactive" });
  });
});

describe("a bot of the responsible's group", () => {
  const answering = (people: Record<string, Permission[]>, owners: Record<string, string>) => createTurnAuthority({
    permissionsOf: (key) => (people[key] ? new Set(people[key]) : null), ownerOf: (botId) => owners[botId] ?? null, useOnly: USE,
    respondsFor: (person, botId) => person === ANA && botId === "branch",
  });

  it("is edited and managed through the responsible's own bot, and no other is", () => {
    const turns = answering({ [ANA]: [], [DIEGO]: [] }, { dmzbot: ANA, branch: DIEGO, outside: DIEGO });
    for (const ask of [turns.mayEdit, turns.mayManage]) {
      expect(ask({ botId: "dmzbot", actor: ANA }, "branch")).toEqual({ ok: true });
      expect(ask({ botId: "dmzbot", actor: ANA }, "outside")).toMatchObject({ ok: false, permission: "bots.manage", reason: "actor-lacks" });
      expect(ask({ botId: "dmzbot" }, "branch")).toMatchObject({ ok: false, reason: "no-actor" });
    }
  });

  it("takes the owner of the bot that runs to manage it too, and owning it is not managing it", () => {
    const turns = answering({ [ANA]: [], [DIEGO]: [] }, { branch: DIEGO });
    expect(turns.mayEdit({ botId: "branch", actor: ANA }, "branch")).toEqual({ ok: true }); // Diego owns it
    expect(turns.mayManage({ botId: "branch", actor: ANA }, "branch")).toMatchObject({ ok: false, reason: "owner-lacks" });
  });
});
