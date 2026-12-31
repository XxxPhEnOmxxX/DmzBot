import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { LinkEnd } from "../../shared/agent-link.ts";
import { agentLinkStore } from "../identity/agent-links.ts";
import { readAudit } from "../identity/audit.ts";
import { openIdentityDb } from "../identity/db.ts";
import { factsOf, world, type World } from "./fixtures.ts";
import { agentLinks } from "./links.ts";

let dir: string;
let db: DatabaseSync;
let at: World;
let now: number;
let ids: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-links-"));
  db = openIdentityDb(dir);
  for (const id of ["ana", "bruno", "gina", "sam", "adm"]) {
    db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', 'member', 'active', 0, 0)").run(id, `${id}@example.test`);
  }
  at = world();
  now = 100;
  ids = 0;
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const service = () => agentLinks({ store: agentLinkStore(db), facts: factsOf(at), now: () => now, newId: () => `l${++ids}` });
const person = (id: string): LinkEnd => ({ kind: "person", id });
const bot = (id: string): LinkEnd => ({ kind: "bot", id });
const terms = { can: ["ask" as const] };
const events = () => readAudit(db, {}).events.map((line) => line.event).reverse();
const invite = () => service().request("ana", { from: person("ana"), to: person("bruno"), ...terms });

describe("invite and accept", () => {
  it("is pending until the owner of who answers accepts, on their terms", () => {
    const made = invite();
    expect(made).toMatchObject({ ok: true, link: { id: "l1", state: "pending", requestedBy: "ana", grantedBy: null } });
    expect(service().accept("ana", "l1")).toEqual({ ok: false, reason: "not-yours" });
    const accepted = service().accept("bruno", "l1", { can: ["ask"], expiresAt: 500 });
    expect(accepted).toMatchObject({ ok: true, link: { state: "active", grantedBy: "bruno", grantedAt: 100, expiresAt: 500 } });
    expect(events()).toEqual(["agents.link-created", "agents.link-accepted"]);
    expect(service().accept("bruno", "l1")).toEqual({ ok: false, reason: "not-pending" });
  });

  it("is born active when who asks is who grants", () => {
    expect(service().request("gina", { from: { kind: "group", id: "sales", scope: "people" }, to: bot("billing"), can: ["ask", "work"] }))
      .toMatchObject({ ok: true, link: { state: "active", grantedBy: "gina" } });
  });

  it("takes a group's people only as who asks, never as who is asked", () => {
    const people = { kind: "group" as const, id: "sales", scope: "people" as const };
    expect(service().request("sam", { from: bot("billing"), to: people, can: ["ask"] })).toEqual({ ok: false, reason: "group-asks-only" });
    expect(service().request("gina", { from: person("gina"), to: people, can: ["ask"] })).toEqual({ ok: false, reason: "group-asks-only" });
  });

  it("refuses who speaks for neither end", () => {
    expect(service().request("sam", { from: person("ana"), to: person("bruno"), ...terms })).toEqual({ ok: false, reason: "not-yours" });
  });

  it("keeps one living link each way, and an expired one gives way", () => {
    invite();
    expect(invite()).toEqual({ ok: false, reason: "exists" });
    expect(service().request("bruno", { from: person("bruno"), to: person("ana"), ...terms })).toMatchObject({ ok: true });
    service().accept("bruno", "l1", { ...terms, expiresAt: 150 });
    now = 200;
    expect(invite()).toMatchObject({ ok: true });
    expect(agentLinkStore(db).get("l1")).toMatchObject({ state: "ended", endedBy: null });
  });

  it.each([
    ["no ability", { can: [] }],
    ["something released in the requester's mode", { can: ["ask"], released: { sources: ["memory"] } }],
    ["a date already past", { can: ["ask"], expiresAt: 100 }],
    ["no rounds", { can: ["ask"], maxRounds: 0 }],
    ["a class nobody releases", { can: ["ask"], mode: "granted", released: { classes: ["grant-access"] } }],
  ])("refuses %s", (_name, bad) => {
    expect(service().request("ana", { from: person("ana"), to: person("bruno"), ...bad } as never)).toEqual({ ok: false, reason: "invalid" });
  });

  it("does not let who accepts release what they do not hold", () => {
    service().request("gina", { from: bot("billing"), to: person("bruno"), ...terms });
    at.notHeld.add("bruno:calendar");
    expect(service().accept("bruno", "l1", { can: ["ask"], mode: "granted", released: { sources: ["calendar"] } })).toEqual({ ok: false, reason: "not-held" });
  });

  it("refuses when either end is a disabled person", () => {
    at.inactive.add("ana");
    expect(invite()).toEqual({ ok: false, reason: "inactive" });
  });

  it("lets the invited side refuse, and the asking side give up", () => {
    invite();
    expect(service().end("bruno", "l1")).toMatchObject({ ok: true, link: { state: "ended", endedBy: "bruno" } });
    invite();
    expect(service().end("ana", "l2")).toMatchObject({ ok: true });
    expect(events()).toEqual(["agents.link-created", "agents.link-refused", "agents.link-created", "agents.link-ended"]);
  });
});

describe("authority that went away", () => {
  const toBot = () => {
    at.managers.add("sam");
    service().request("ana", { from: person("ana"), to: bot("billing"), ...terms });
  };

  it("does not accept the invite of who is no longer active", () => {
    invite();
    at.inactive.add("ana");
    expect(service().accept("bruno", "l1")).toEqual({ ok: false, reason: "inactive" });
    expect(agentLinkStore(db).get("l1")).toMatchObject({ state: "pending", grantedBy: null });
  });

  it("lets another who may grant take over, on a new grant that keeps nothing the former one released", () => {
    toBot();
    const files = [{ name: "prices.pdf", path: "/tmp/prices.pdf" }];
    expect(service().accept("gina", "l1", { can: ["ask"], mode: "granted", released: { files } })).toMatchObject({ ok: true });
    expect(service().accept("sam", "l1")).toEqual({ ok: false, reason: "not-pending" });
    at.inactive.add("gina");
    at.managers.delete("gina");
    now = 300;
    expect(service().accept("bruno", "l1")).toEqual({ ok: false, reason: "not-yours" });
    expect(service().accept("sam", "l1")).toMatchObject({ ok: true, link: { state: "active", grantedBy: "sam", grantedAt: 300, mode: "requester", released: {} } });
  });

  it("keeps nothing the former one released when another who may grant widens it instead of accepting", () => {
    toBot();
    const files = [{ name: "prices.pdf", path: "/tmp/prices.pdf" }];
    service().accept("gina", "l1", { can: ["ask"], mode: "granted", released: { files } });
    at.inactive.add("gina");
    at.managers.delete("gina");
    now = 300;
    // Narrowing takes no new yes: the grant stays the former one's, and paused.
    expect(service().change("sam", "l1", { expiresAt: 900 })).toMatchObject({ ok: true, link: { grantedBy: "gina", released: { files } } });
    expect(service().change("sam", "l1", { can: ["ask", "work"] }))
      .toMatchObject({ ok: true, link: { state: "active", can: ["ask", "work"], grantedBy: "sam", grantedAt: 300, mode: "requester", expiresAt: 900 } });
    expect(agentLinkStore(db).get("l1")!.released).toStrictEqual({});
  });

  it("is taken over even when who asked for it has left, and asks the admin again", () => {
    service().setPolicy("adm", "admin");
    at.leads.set("finance", "gina");
    const groups = { from: { kind: "group" as const, id: "sales", scope: "bots-all" as const }, to: { kind: "group" as const, id: "finance", scope: "bots-all" as const } };
    service().request("sam", { ...groups, ...terms });
    service().accept("gina", "l1");
    service().approve("adm", "l1");
    at.inactive.add("sam");
    at.inactive.add("gina");
    at.leads.set("finance", "bruno");
    expect(service().accept("bruno", "l1")).toMatchObject({ ok: true, link: { state: "pending", grantedBy: "bruno", adminBy: null } });
  });
});

describe("without a person", () => {
  it("never creates, accepts or widens", () => {
    invite();
    expect(service().request(null, { from: person("ana"), to: bot("billing"), ...terms })).toEqual({ ok: false, reason: "no-person" });
    expect(service().accept(null, "l1")).toEqual({ ok: false, reason: "no-person" });
    expect(service().change(null, "l1", { can: ["ask", "work"] })).toEqual({ ok: false, reason: "no-person" });
    expect(service().approve(null, "l1")).toEqual({ ok: false, reason: "no-person" });
  });
});

describe("change, pause and undo", () => {
  beforeEach(() => {
    invite();
    service().accept("bruno", "l1", { can: ["ask", "notify"] });
  });

  it("lets either side narrow and only the granting side widen", () => {
    expect(service().change("ana", "l1", { can: ["ask"] })).toMatchObject({ ok: true, link: { can: ["ask"], grantedBy: "bruno" } });
    expect(service().change("ana", "l1", { can: ["ask", "notify"] })).toEqual({ ok: false, reason: "not-yours" });
    expect(service().change("bruno", "l1", { can: ["ask", "notify"] })).toMatchObject({ ok: true });
    expect(service().change("sam", "l1", { can: ["ask"] })).toEqual({ ok: false, reason: "not-yours" });
  });

  it("gives each side its own pause, and each side takes only its own back", () => {
    expect(service().pause("ana", "l1")).toMatchObject({ ok: true, link: { fromPausedBy: "ana", toPausedBy: null } });
    service().pause("bruno", "l1");
    expect(service().resume("ana", "l1")).toMatchObject({ ok: true, link: { fromPausedBy: null, toPausedBy: "bruno" } });
    expect(service().resume("ana", "l1")).toEqual({ ok: false, reason: "not-paused" });
  });

  it("is undone by either side, for good", () => {
    expect(service().end("ana", "l1")).toMatchObject({ ok: true, link: { state: "ended" } });
    expect(service().pause("bruno", "l1")).toEqual({ ok: false, reason: "ended" });
    expect(service().end("sam", "nope")).toEqual({ ok: false, reason: "unknown" });
    expect(events().slice(-1)).toEqual(["agents.link-ended"]);
  });
});

describe("the installation setting (Q779)", () => {
  it("is set by an admin only", () => {
    expect(service().setPolicy("ana", "nobody")).toEqual({ ok: false, reason: "not-yours" });
    expect(service().setPolicy("adm", "nobody")).toEqual({ ok: true });
    expect(events()).toEqual(["agents.link-policy"]);
  });

  it("nobody: no new link between two people's agents or two groups", () => {
    service().setPolicy("adm", "nobody");
    expect(invite()).toEqual({ ok: false, reason: "policy" });
    expect(service().request("gina", { from: { kind: "group", id: "sales", scope: "people" }, to: { kind: "group", id: "finance", scope: "bots-all" }, ...terms })).toEqual({ ok: false, reason: "policy" });
    expect(service().request("ana", { from: person("ana"), to: bot("billing"), ...terms })).toMatchObject({ ok: true });
  });

  it("admin: waits for the admin besides the owner, again after widening", () => {
    service().setPolicy("adm", "admin");
    invite();
    expect(service().approve("bruno", "l1")).toEqual({ ok: false, reason: "not-yours" });
    expect(service().accept("bruno", "l1")).toMatchObject({ ok: true, link: { state: "pending", grantedBy: "bruno" } });
    expect(service().approve("adm", "l1")).toMatchObject({ ok: true, link: { state: "active", adminBy: "adm" } });
    expect(service().change("bruno", "l1", { can: ["ask", "notify"] })).toMatchObject({ ok: true, link: { state: "pending", adminBy: null } });
  });

  it("admin first, then the owner, also works", () => {
    service().setPolicy("adm", "admin");
    invite();
    expect(service().approve("adm", "l1")).toMatchObject({ ok: true, link: { state: "pending" } });
    expect(service().accept("bruno", "l1")).toMatchObject({ ok: true, link: { state: "active", adminBy: "adm" } });
  });
});

describe("between two people's own agents (U5)", () => {
  const refused = { ok: false, reason: "personal-only" };

  it("is never asked, accepted or widened to giving work or releasing anything", () => {
    expect(service().request("ana", { from: person("ana"), to: person("bruno"), can: ["work"] })).toEqual(refused);
    expect(service().request("bruno", { from: person("ana"), to: person("bruno"), can: ["ask"], mode: "granted", released: { sources: ["memory"] } })).toEqual(refused);
    service().request("ana", { from: person("ana"), to: person("bruno"), can: ["notify"] });
    expect(service().accept("bruno", "l1", { can: ["notify", "work"] })).toEqual(refused);
    expect(service().accept("bruno", "l1", { can: ["notify", "ask"] })).toMatchObject({ ok: true });
    expect(service().change("bruno", "l1", { can: ["ask", "work"] })).toEqual(refused);
    expect(service().change("bruno", "l1", { mode: "granted", released: { sources: ["memory"] } })).toEqual(refused);
    expect(service().change("bruno", "l1", { can: ["notify"] })).toMatchObject({ ok: true });
  });

  it("lets a link recorded before be narrowed, whatever is left in it", () => {
    service().request("ana", { from: person("ana"), to: person("bruno"), can: ["ask"] });
    const store = agentLinkStore(db);
    store.save({ ...store.get("l1")!, can: ["ask", "work"], state: "active", grantedBy: "bruno", grantedAt: 1 });
    expect(service().change("bruno", "l1", { maxRounds: 2 })).toMatchObject({ ok: true });
  });
});
