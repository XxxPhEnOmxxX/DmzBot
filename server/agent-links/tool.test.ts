import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { agentLinkStore } from "../identity/agent-links.ts";
import { openIdentityDb } from "../identity/db.ts";
import { factsOf, linkRecord, world } from "./fixtures.ts";
import { createLinkTool, type LinkToolDeps } from "./tool.ts";

const DAY = 86_400_000;
const people = [{ id: "ana", name: "Ana Souza", email: "ana@acme.test" }, { id: "bruno", name: "Bruno Lima", email: "bruno@acme.test" }, { id: "adm", name: "Adm", email: "adm@acme.test" }];
const groups = [{ id: "sales", name: "Sales" }, { id: "finance", name: "Finance" }, { id: "north-desk", name: "Desk" }, { id: "south-desk", name: "Desk" }];
const botNames: Record<string, string> = { "ana-bot": "DmzBot", "bruno-bot": "DmzBot", billing: "Billing", stock: "Stock" };
const cleanups: Array<() => void> = [];
afterEach(() => { for (const close of cleanups.splice(0)) close(); });

function server(over: Partial<LinkToolDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-link-tool-"));
  const db = openIdentityDb(dir);
  for (const { id, email } of people) db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', 'member', 'active', 0, 0)").run(id, email);
  cleanups.push(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const store = agentLinkStore(db);
  const at = world();
  const lines: Array<[string, string, Record<string, unknown>]> = [];
  const told: Array<[string, string, Record<string, unknown>]> = [];
  let turn = { person: "ana" as string | null, behind: true, private: true, room: false, link: false, outside: false };
  let made = 0;
  const claimed = new Set<string>();
  const deps: LinkToolDeps = {
    store,
    facts: factsOf(at),
    now: () => 1_000,
    newId: () => { let id = `l${++made}`; while (store.get(id)) id = `l${++made}`; return id; },
    requester: () => turn.person,
    personBehind: () => turn.behind,
    privateTo: () => (turn.private ? turn.person ?? "ana" : "someone-else"),
    inRoom: () => turn.room,
    answersLink: () => turn.link,
    readOutside: () => turn.outside,
    people: () => people,
    groups: () => groups,
    bot: (id) => (botNames[id] ? { id, name: botNames[id]! } : null),
    sees: (_person, botId) => botId !== "stock",
    seesPerson: () => true,
    say: (threadId, key, params) => void lines.push([threadId, key, params]),
    tell: (person, key, params) => void told.push([person, key, params]),
    saySettings: (threadId, params) => void lines.push([threadId, "settings", params]),
    sayReads: (threadId, params) => void lines.push([threadId, "reads", params]),
    claim: (key) => !claimed.has(key) && Boolean(claimed.add(key)),
    ...over,
  };
  const tool = createLinkTool(deps);
  const as = (person: string | null, changes: Partial<typeof turn> = {}) => {
    turn = { person, behind: true, private: true, room: false, link: false, outside: false, ...changes };
    const botId = person === "bruno" ? "bruno-bot" : "ana-bot";
    return (args: Record<string, unknown>) => tool.run({ botId, threadId: `${person ?? "nobody"}-chat`, generation: "g" }, args);
  };
  return { as, tool, store, lines, told, at, deps };
}

/** A shared bot asks a person's own agent and waits: the pair on which apps, memory and files may still be released. */
function billingAsks<T extends ReturnType<typeof server>>(at: T, to = "bruno"): T {
  at.store.insert(linkRecord({ id: "l1", from: { kind: "bot", id: "billing" }, to: { kind: "person", id: to }, requestedBy: "adm", grantedBy: null, grantedAt: null, state: "pending" }));
  return at;
}

describe("the agent's link tool", () => {
  it("invites by a person's name, tells the other side, and says how to undo", () => {
    const at = server();
    expect(at.as("ana")({ action: "invite", with: "bruno lima", can: ["ask"], days: 30 })).toMatchObject({ ok: true });
    expect(at.store.get("l1")).toMatchObject({ from: { kind: "person", id: "ana" }, to: { kind: "person", id: "bruno" }, state: "pending", expiresAt: 1_000 + 30 * DAY });
    expect(at.told).toEqual([["bruno", "invited", expect.objectContaining({ name: "Ana Souza" })]]);
    expect(at.lines).toEqual([["ana-chat", "invite", { from: "Ana Souza", to: "Bruno Lima", can: ["ask"] }]]);
  });

  // The bot took a link's id for the teammate to call.
  it("says in the list that a link's id is not a bot, and where the one to call is", () => {
    const at = server();
    expect(at.as("ana")({ action: "list" }).text).toBe("No links.");
    at.as("ana")({ action: "invite", with: "bruno@acme.test" });
    expect(at.as("ana")({ action: "list" }).text.split("\n").at(-1)).toBe("A link's id is not a bot: to ask through one, call the bot that list_bots shows \"by link\".");
  });

  it("lets only the other owner accept, who is told and told how to undo", () => {
    const at = server();
    at.as("ana")({ action: "invite", with: "bruno@acme.test" });
    expect(at.as("ana")({ action: "accept", link: "l1" })).toMatchObject({ ok: false });
    expect(at.as("bruno")({ action: "list" }).text).toMatch(/l1: .*waiting for your yes/);
    at.told.length = 0;
    expect(at.as("bruno")({ action: "accept", link: "l1" })).toMatchObject({ ok: true });
    expect(at.store.get("l1")).toMatchObject({ state: "active", grantedBy: "bruno" });
    expect(at.lines.at(-1)).toEqual(["bruno-chat", "accept", { from: "Ana Souza", to: "Bruno Lima", can: ["notify"] }]);
    expect(at.told).toEqual([["ana", "accepted", expect.objectContaining({ name: "Bruno Lima" })]]);
  });

  it("lets another who manages the bot take over a link its grantor can no longer hold", () => {
    const at = server();
    at.as("ana")({ action: "invite", with: "billing" });
    at.at.managers.add("bruno");
    expect(at.as("adm")({ action: "accept", link: "l1" })).toMatchObject({ ok: true });
    at.at.inactive.add("adm");
    at.at.managers.delete("adm");
    expect(at.as("bruno")({ action: "list" }).text).toContain("paused (grantor; accept takes it over)");
    expect(at.as("bruno", { outside: true })({ action: "accept", link: "l1" })).toMatchObject({ ok: false });
    expect(at.as("bruno")({ action: "accept", link: "l1" })).toMatchObject({ ok: true });
    expect(at.store.get("l1")).toMatchObject({ state: "active", grantedBy: "bruno" });
  });

  it("answers the same way for a person who does not exist and for one it may not link", () => {
    const at = server();
    at.at.inactive.add("bruno");
    const unknown = at.as("ana")({ action: "invite", with: "nobody@acme.test" });
    // An address of another install lands here too: the answer must not leave the bot asking for a better one.
    expect(at.as("ana")({ action: "invite", with: "https://example.invalid" })).toEqual(unknown);
    expect(unknown.text).toBe("That can't be linked from here. Nothing was sent. Links only reach people, bots and groups of this install: another server or install can't be linked at all, so don't ask for its address or invite.");
    expect(at.as("ana")({ action: "invite", with: "bruno@acme.test" })).toEqual(unknown);
    expect(at.as("ana")({ action: "invite", with: "stock" })).toEqual(unknown);
    const none = at.as("ana")({ action: "end", link: "nope" });
    at.at.inactive.clear();
    at.as("ana")({ action: "invite", with: "bruno@acme.test" });
    expect(at.as("adm")({ action: "pause", link: "l1" })).toEqual(none);
  });

  const invited = () => {
    const at = server();
    at.as("ana")({ action: "invite", with: "bruno@acme.test", can: ["ask", "notify"] });
    return at;
  };
  const withAccepted = () => {
    const at = invited();
    at.as("bruno")({ action: "accept", link: "l1", can: ["ask"] });
    return at;
  };

  it.each<[string, Parameters<ReturnType<typeof server>["as"]>[1]]>([
    ["no person asked", { person: null }],
    ["no person is behind the turn", { behind: false }],
    ["the conversation is not theirs alone", { private: false }],
    ["it is a room", { room: true }],
    ["it answers a link", { link: true }],
  ])("writes nothing when %s", (_name, changes) => {
    const at = invited();
    for (const action of ["accept", "refuse", "end", "pause"]) expect(at.as("bruno", changes)({ action, link: "l1" })).toMatchObject({ ok: false });
    expect(at.as("bruno", changes)({ action: "invite", with: "ana@acme.test" })).toMatchObject({ ok: false });
    expect(at.store.list()).toHaveLength(1);
    expect(at.store.get("l1")).toMatchObject({ state: "pending" });
  });

  describe("after outside content was read in the conversation", () => {
    const tainted = { outside: true };

    it("gives nothing: no invite, accept, resume or widening", () => {
      const fresh = invited();
      expect(fresh.as("bruno", tainted)({ action: "accept", link: "l1" }).text).toMatch(/new conversation/);
      expect(fresh.as("ana", tainted)({ action: "invite", with: "adm@acme.test" })).toMatchObject({ ok: false });
      const at = withAccepted();
      expect(at.as("bruno", tainted)({ action: "limit", link: "l1", can: ["ask", "notify"] })).toMatchObject({ ok: false });
      at.as("bruno")({ action: "pause", link: "l1" });
      expect(at.as("bruno", tainted)({ action: "resume", link: "l1" })).toMatchObject({ ok: false });
      expect(at.store.get("l1")).toMatchObject({ can: ["ask"], toPausedBy: "bruno" });
    });

    it("still cuts: limit, pause, undo and refuse", () => {
      const at = withAccepted();
      expect(at.as("bruno", tainted)({ action: "limit", link: "l1", days: 1 })).toMatchObject({ ok: true });
      expect(at.as("bruno", tainted)({ action: "pause", link: "l1" })).toMatchObject({ ok: true });
      expect(at.as("bruno", tainted)({ action: "end", link: "l1" })).toMatchObject({ ok: true });
      expect(invited().as("bruno", tainted)({ action: "refuse", link: "l1" })).toMatchObject({ ok: true });
    });

    it("is assumed when the server cannot tell", () => {
      const at = server({ readOutside: undefined });
      expect(at.as("ana")({ action: "invite", with: "bruno@acme.test" })).toMatchObject({ ok: false });
      expect(at.store.list()).toEqual([]);
    });
  });

  it("undoes for either side and tells the other, without a reason", () => {
    const at = withAccepted();
    at.told.length = 0;
    expect(at.as("ana")({ action: "end", link: "l1" })).toMatchObject({ ok: true });
    expect(at.told).toEqual([["bruno", "ended", { name: "Ana Souza" }]]);
  });

  it("refuses an invitation with refuse, and keeps an accepted link for end", () => {
    const at = withAccepted();
    expect(at.as("bruno")({ action: "refuse", link: "l1" }).text).toMatch(/use end/);
    expect(at.store.get("l1")).toMatchObject({ state: "active" });
  });

  it("asks the admin too where the installation does", () => {
    const at = server();
    at.store.setPolicy("admin");
    at.as("ana")({ action: "invite", with: "bruno@acme.test" });
    at.as("bruno")({ action: "accept", link: "l1" });
    expect(at.store.get("l1")).toMatchObject({ state: "pending" });
    expect(at.told.some(([person]) => person === "adm")).toBe(true);
    expect(at.as("adm")({ action: "accept", link: "l1" })).toMatchObject({ ok: true });
    expect(at.store.get("l1")).toMatchObject({ state: "active", adminBy: "adm" });
  });

  it("lists in a turn with no person only what the person's own agent has, and writes nothing", () => {
    const at = withAccepted();
    expect(at.as(null, { behind: false })({ action: "list" }).text).toMatch(/l1/);
    expect(at.as(null, { behind: false })({ action: "end", link: "l1" })).toMatchObject({ ok: false });
    expect(at.as(null, { private: false })({ action: "list" }).text).not.toMatch(/l1/);
  });

  it("tells who manages a bot when it is the one invited", () => {
    const tell = vi.fn();
    const at = server({ tell });
    at.as("ana")({ action: "invite", with: "billing" });
    expect(tell).toHaveBeenCalledWith("adm", "invited", expect.anything());
    expect(tell).not.toHaveBeenCalledWith("bruno", expect.anything(), expect.anything());
  });

  describe("the installation's settings", () => {
    it("are read and changed by who administers, in conversation", () => {
      const at = server();
      expect(at.as("adm")({ action: "settings" }).text).toBe("Rounds per request: 4. Links between people's agents: owners.");
      expect(at.as("adm")({ action: "settings", rounds: 9, policy: "admin" })).toEqual({ ok: true, text: "Rounds per request: 9. Links between people's agents: admin." });
      expect([at.store.rounds(), at.store.policy()]).toEqual([9, "admin"]);
      expect(at.lines).toEqual([["adm-chat", "settings", { rounds: 9, policy: "admin" }]]);
    });

    it("are refused to anyone else", () => {
      const at = server();
      expect(at.as("ana")({ action: "settings", policy: "nobody" })).toMatchObject({ ok: false, text: expect.stringMatching(/administers/) });
      expect(at.as("ana")({ action: "settings" })).toMatchObject({ ok: false });
      expect([at.store.rounds(), at.store.policy()]).toEqual([null, "owners"]);
    });

    it("are not changed after outside content, or with no person behind", () => {
      const at = server();
      expect(at.as("adm", { outside: true })({ action: "settings", rounds: 2 }).text).toMatch(/new conversation/);
      expect(at.as("adm", { outside: true })({ action: "settings" })).toMatchObject({ ok: true });
      expect(at.as("adm", { behind: false })({ action: "settings", rounds: 2 })).toMatchObject({ ok: false });
      expect(at.store.rounds()).toBeNull();
    });

    it("keep the rounds within what one link may name", () => {
      expect(server().as("adm")({ action: "settings", rounds: 101 })).toMatchObject({ ok: false });
    });
  });

  describe("releasing an app for reading", () => {
    const invited = (over: Partial<LinkToolDeps> = {}) => {
      return billingAsks(server(over));
    };

    it("happens at the yes, and the conversation says in words what the other side can now read", () => {
      const at = invited();
      const answer = at.as("bruno")({ action: "accept", link: "l1", use: ["googlecalendar"] });
      expect(answer).toMatchObject({ ok: true, text: expect.stringContaining("reads: googlecalendar") });
      expect(at.store.get("l1")).toMatchObject({ state: "active", mode: "granted", released: { sources: ["app:googlecalendar"] } });
      expect(at.lines.at(-1)).toEqual(["bruno-chat", "reads", { from: "Billing", apps: ["googlecalendar"] }]);
    });

    it("is refused for an app the person has not connected, and nothing is accepted", () => {
      const at = invited();
      at.at.notHeld.add("bruno:app:gmail");
      expect(at.as("bruno")({ action: "accept", link: "l1", use: ["gmail"] })).toMatchObject({ ok: false, text: expect.stringMatching(/connect/i) });
      expect(at.store.get("l1")).toMatchObject({ state: "pending", released: {} });
    });

    it("is not the asking side's to do, nor a bot link's", () => {
      const at = invited();
      at.as("bruno")({ action: "accept", link: "l1" });
      expect(at.as("adm")({ action: "limit", link: "l1", use: ["googlecalendar"] })).toMatchObject({ ok: false });
      at.as("ana")({ action: "invite", with: "billing" });
      expect(at.as("adm")({ action: "accept", link: "l2", use: ["googlecalendar"] })).toMatchObject({ ok: false, text: expect.stringMatching(/own agent/) });
      expect(at.store.get("l1")).toMatchObject({ released: {} });
    });

    it("widens only from a clean conversation, and is taken back from any", () => {
      const at = invited();
      at.as("bruno")({ action: "accept", link: "l1" });
      expect(at.as("bruno", { outside: true })({ action: "limit", link: "l1", use: ["googlecalendar"] })).toMatchObject({ ok: false });
      expect(at.as("bruno")({ action: "limit", link: "l1", use: ["googlecalendar", "gmail"] })).toMatchObject({ ok: true });
      expect(at.lines.at(-1)).toEqual(["bruno-chat", "reads", { from: "Billing", apps: ["googlecalendar", "gmail"] }]);
      expect(at.as("bruno", { outside: true })({ action: "limit", link: "l1", use: [] })).toMatchObject({ ok: true });
      expect(at.store.get("l1")).toMatchObject({ mode: "granted", released: {} });
    });

    it("releases the person's memory with that agent by the same list, and says it", () => {
      const at = invited();
      const answer = at.as("bruno")({ action: "accept", link: "l1", use: ["memory", "gmail"] });
      expect(answer).toMatchObject({ ok: true, text: expect.stringContaining("reads: gmail, memory") });
      expect(at.store.get("l1")).toMatchObject({ mode: "granted", released: { sources: ["app:gmail", "memory"] } });
      expect(at.lines.at(-1)).toEqual(["bruno-chat", "reads", { from: "Billing", apps: ["gmail"], memory: true }]);
      expect(at.as("bruno", { outside: true })({ action: "limit", link: "l1", use: [] })).toMatchObject({ ok: true });
      expect(at.store.get("l1")).toMatchObject({ released: {} });
    });

    it("gives no memory from a conversation with outside content, nor on a link to a shared bot", () => {
      const at = invited();
      expect(at.as("bruno", { outside: true })({ action: "accept", link: "l1", use: ["memory"] })).toMatchObject({ ok: false });
      at.as("ana")({ action: "invite", with: "billing" });
      expect(at.as("adm")({ action: "accept", link: "l2", use: ["memory"] })).toMatchObject({ ok: false, text: expect.stringMatching(/own agent/) });
    });
  });
});


// Writing on a link (L6b, Q896): a Gmail draft or a sent message, only to the addresses the owner lists.
describe("releasing writes", () => {
  const invited = () => {
    return billingAsks(server());
  };
  const accept = (at: ReturnType<typeof server>, over: Record<string, unknown>) => at.as("bruno")({ action: "accept", link: "l1", ...over });

  it("keeps the classes, Gmail and the addresses in one form, and tells the owner what may now be written", () => {
    const at = invited();
    const answer = accept(at, { use: ["gmail", "write", "send-pay", "Carla <Carla@Example.com>", "carla@example.com."] });
    expect(answer).toMatchObject({ ok: true, text: expect.stringContaining("writes: write, send-pay | to: carla@example.com") });
    expect(at.store.get("l1")).toMatchObject({ mode: "granted", released: { sources: ["app:gmail"], classes: ["write", "send-pay"], recipients: ["carla@example.com"] } });
    expect(at.lines).toContainEqual(["bruno-chat", "reads", { from: "Billing", apps: ["gmail"], writes: { classes: ["write", "send-pay"], recipients: ["carla@example.com"] } }]);
    expect(at.as("adm")({ action: "list" }).text, "the asking side is not shown the owner's addresses").not.toContain("carla");
  });

  it.each([
    ["without Gmail", { use: ["send-pay", "carla@example.com"] }, /gmail/i],
    ["without addresses", { use: ["gmail", "send-pay"] }, /address/i],
    ["with an address outside ASCII", { use: ["gmail", "write", "carla@exаmple.com"] }, /ASCII/],
    ["with an xn-- domain", { use: ["gmail", "write", "carla@xn--p1ai.com"] }, /xn--/],
    ["with something that is no address", { use: ["gmail", "write", "carla"] }, /address/i],
    ["with more than ten", { use: ["gmail", "write", ...Array.from({ length: 11 }, (_, n) => `p${n}@example.com`)] }, /10/],
  ])("refuses %s, and says why", (_what, over, why) => {
    const at = invited();
    expect(accept(at, over)).toMatchObject({ ok: false, text: expect.stringMatching(why) });
    expect(at.store.get("l1")!.released).toEqual({});
  });

  it("is only the owner's, on their own agent", () => {
    const at = invited();
    expect(accept(at, { use: ["gmail"] })).toMatchObject({ ok: true });
    expect(at.as("adm")({ action: "limit", link: "l1", use: ["ana@acme.test"] })).toMatchObject({ ok: false, text: expect.stringMatching(/own agent/) });
  });

  it("adds an address only from a conversation that read nothing outside, and removes one from any", () => {
    const at = invited();
    accept(at, { use: ["gmail", "send-pay", "carla@example.com", "dani@example.com"] });
    expect(at.as("bruno", { outside: true })({ action: "limit", link: "l1", use: ["carla@example.com", "evil@example.com"] })).toMatchObject({ ok: false });
    expect(at.as("bruno", { outside: true })({ action: "limit", link: "l1", use: ["carla@example.com"] })).toMatchObject({ ok: true });
    expect(at.store.get("l1")!.released).toEqual({ sources: ["app:gmail"], classes: ["send-pay"], recipients: ["carla@example.com"] });
    expect(at.as("bruno", { outside: true })({ action: "limit", link: "l1", use: ["gmail"] })).toMatchObject({ ok: true });
    expect(at.store.get("l1")!.released).toEqual({ sources: ["app:gmail"] });
  });
});

describe("releasing events on the calendar", () => {
  const at = () => {
    return billingAsks(server());
  };
  const accept = (made: ReturnType<typeof server>, use: string[]) => made.as("bruno")({ action: "accept", link: "l1", use });

  it("needs no address to create events, and keeps one with send-pay for the invitations", () => {
    const made = at();
    expect(accept(made, ["googlecalendar", "write"])).toMatchObject({ ok: true, text: expect.stringContaining("writes: write") });
    expect(made.store.get("l1")!.released).toEqual({ sources: ["app:googlecalendar"], classes: ["write"] });
    expect(made.lines).toContainEqual(["bruno-chat", "reads", { from: "Billing", apps: ["googlecalendar"], writes: { classes: ["write"], recipients: [] } }]);
    expect(made.as("bruno")({ action: "limit", link: "l1", use: ["googlecalendar", "write", "send-pay", "carla@example.com"] })).toMatchObject({ ok: true });
    expect(made.store.get("l1")!.released).toEqual({ sources: ["app:googlecalendar"], classes: ["write", "send-pay"], recipients: ["carla@example.com"] });
  });

  it.each([
    ["send-pay with nothing to send with", ["googlecalendar", "send-pay", "carla@example.com"], /write/],
    ["send-pay without an address", ["googlecalendar", "write", "send-pay"], /address/i],
    ["an address that nothing would use", ["googlecalendar", "write", "carla@example.com"], /address/i],
    ["write with no app of it", ["memory", "write"], /Calendar/],
  ])("refuses %s", (_what, use, why) => {
    const made = at();
    expect(accept(made, use)).toMatchObject({ ok: false, text: expect.stringMatching(why) });
    expect(made.store.get("l1")!.released).toEqual({});
  });
});

describe("releasing deletion", () => {
  const at = () => {
    return billingAsks(server());
  };
  const accept = (made: ReturnType<typeof server>, use: string[]) => made.as("bruno")({ action: "accept", link: "l1", use });

  it("is released only when named, and takes no address", () => {
    const made = at();
    expect(accept(made, ["gmail", "googlecalendar", "delete"])).toMatchObject({ ok: true, text: expect.stringContaining("writes: delete") });
    expect(made.store.get("l1")!.released).toEqual({ sources: ["app:googlecalendar", "app:gmail"], classes: ["delete"] });
    expect(made.as("bruno")({ action: "limit", link: "l1", use: ["gmail", "write", "carla@example.com"] })).toMatchObject({ ok: true });
    expect(made.store.get("l1")!.released.classes).toEqual(["write"]);
  });

  it.each([
    ["delete with no app of it", ["memory", "delete"], /Calendar/],
    ["an address nothing would use", ["gmail", "delete", "carla@example.com"], /address/i],
  ])("refuses %s", (_what, use, why) => {
    const made = at();
    expect(accept(made, use)).toMatchObject({ ok: false, text: expect.stringMatching(why) });
    expect(made.store.get("l1")!.released).toEqual({});
  });
});

describe("letting a group's people ask", () => {
  const invite = { action: "invite", from_group: "sales", with: "billing" };

  it("holds at once when who manages the bot says it, and names the group", () => {
    const at = server();
    at.at.managers.add("bruno");
    expect(at.as("bruno")(invite)).toMatchObject({ ok: true });
    expect(at.store.get("l1")).toMatchObject({ from: { kind: "group", id: "sales", scope: "people" }, to: { kind: "bot", id: "billing" }, state: "active", grantedBy: "bruno" });
    expect(at.lines.at(-1)).toEqual(["bruno-chat", "accept", { from: "Sales", to: "Billing", can: ["ask"] }]);
    expect(at.told).toEqual([]);
  });

  it("waits for who manages the bot when the group's responsible asks, and tells them", () => {
    const at = server();
    at.at.leads.set("sales", "ana");
    at.at.managers = new Set(["bruno"]);
    expect(at.as("ana")(invite)).toMatchObject({ ok: true });
    expect(at.store.get("l1")).toMatchObject({ state: "pending", grantedBy: null });
    expect(at.told).toEqual([["bruno", "invited", { name: "Sales", can: ["ask"] }]]);
    at.told.length = 0;
    expect(at.as("bruno")({ action: "accept", link: "l1" })).toMatchObject({ ok: true });
    expect(at.told).toEqual([["ana", "accepted", { name: "Billing", can: ["ask"] }]]);
  });

  it("is refused to who speaks for neither end, and by name when two groups share it", () => {
    const at = server();
    expect(at.as("bruno")(invite).ok).toBe(false);
    at.at.managers.add("bruno");
    const doubled = at.as("bruno")({ ...invite, from_group: "desk" });
    expect(doubled).toMatchObject({ ok: false });
    expect(doubled.text).toMatch(/north-desk.*south-desk/);
    expect(at.as("bruno")({ ...invite, from_group: "nowhere" }).ok).toBe(false);
    expect(at.as("bruno", { outside: true })(invite).text).toMatch(/new conversation/);
    expect(at.store.list()).toHaveLength(0);
  });

  it("asks a group only for another group's bots, and says so", () => {
    const answer = server().as("ana")({ action: "invite", with: "Sales" });
    expect(answer).toMatchObject({ ok: false });
    expect(answer.text).toMatch(/from_group/);
  });

  it("is listed to who is in the group, who cannot undo it", () => {
    const at = server();
    at.at.managers.add("bruno");
    at.as("bruno")(invite);
    at.at.members.set("adm", []);
    expect(at.as("ana")({ action: "list" }).text).toMatch(/l1: Sales asks Billing/);
    expect(at.as("ana")({ action: "end", link: "l1" }).ok).toBe(false);
  });
});

describe("linking two groups' bots", () => {
  /** Ana answers for Sales and Bruno for Finance. */
  const led = () => {
    const at = server();
    at.at.leads = new Map([["sales", "ana"], ["finance", "bruno"]]);
    return at;
  };
  const invite = { action: "invite", from_group: "Sales", with: "finance" };
  const salesBots = { kind: "group", id: "sales", scope: "bots-coordinator" };
  const financeBots = { kind: "group", id: "finance", scope: "bots-coordinator" };

  it("waits for who leads the asked group, one way only, coordinators by default", () => {
    const at = led();
    expect(at.as("ana")(invite)).toMatchObject({ ok: true });
    expect(at.store.list()).toHaveLength(1);
    expect(at.store.get("l1")).toMatchObject({ from: salesBots, to: financeBots, state: "pending", grantedBy: null });
    expect(at.told).toEqual([["bruno", "invited", expect.objectContaining({ name: "Sales" })]]);
    expect(at.as("ana")({ action: "accept", link: "l1" })).toMatchObject({ ok: false });
    expect(at.as("bruno")({ action: "list" }).text).toMatch(/l1: Sales \(coordinator\) asks Finance \(coordinator\).*waiting for your yes/);
    expect(at.as("bruno")({ action: "accept", link: "l1" })).toMatchObject({ ok: true });
    expect(at.store.get("l1")).toMatchObject({ state: "active", grantedBy: "bruno" });
  });

  it("takes every bot of both groups only when asked to", () => {
    const at = led();
    expect(at.as("ana")({ ...invite, all_bots: true })).toMatchObject({ ok: true });
    expect(at.store.get("l1")).toMatchObject({ from: { scope: "bots-all" }, to: { scope: "bots-all" } });
    expect(at.as("bruno")({ action: "list" }).text).toMatch(/Sales \(all bots\) asks Finance \(all bots\)/);
  });

  it("holds at once when who leads the asked group says it", () => {
    const at = led();
    expect(at.as("bruno")(invite)).toMatchObject({ ok: true });
    expect(at.store.get("l1")).toMatchObject({ state: "active", grantedBy: "bruno" });
  });

  it("is refused to who leads neither, to a group with itself, and after outside content", () => {
    const at = led();
    expect(at.as("adm")(invite)).toMatchObject({ ok: false });
    expect(at.as("ana")({ ...invite, with: "sales" })).toMatchObject({ ok: false });
    expect(at.as("ana", { outside: true })(invite).text).toMatch(/new conversation/);
    expect(at.as("ana")({ action: "invite", with: "billing", all_bots: true })).toMatchObject({ ok: false });
    expect(at.store.list()).toHaveLength(0);
  });

  it("says a link without a coordinator is paused, and the installation's nobody stops it", () => {
    const at = led();
    at.as("bruno")(invite);
    at.at.coordinated.delete("sales");
    expect(at.as("ana")({ action: "list" }).text).toMatch(/paused \(no-coordinator\)/);
    at.store.setPolicy("nobody");
    expect(at.as("ana")({ ...invite, from_group: "finance", with: "sales" })).toMatchObject({ ok: false });
  });
});

describe("releasing files of the person's own (2026-12-13-14, L6d)", () => {
  const POINTED = { name: "prices.txt", path: "/own/prices.txt" };
  const pointing = () => server({ pointFile: (_turn, path) => (path === "prices.txt" ? POINTED : null) });
  async function asked(s: ReturnType<typeof server>) {
    billingAsks(s, "ana");
    return (args: Record<string, unknown>) => s.as("ana")({ link: "l1", ...args });
  }

  it("keeps the pointed file on accept and drops it when use leaves it out, without telling the other side its path", async () => {
    const s = pointing(), ana = await asked(s);
    expect((await ana({ action: "accept", use: ["file:prices.txt"] })).ok).toBe(true);
    expect(s.store.list()[0]).toMatchObject({ mode: "granted", released: { files: [POINTED] } });
    expect(JSON.stringify(s.told)).not.toContain("prices");
    expect((await ana({ action: "limit", use: [] })).ok).toBe(true);
    expect(s.store.list()[0]!.released.files).toBeUndefined();
  });

  it("tells the owner the names, and takes a file only from their own agent's conversation", async () => {
    const s = pointing(), ana = await asked(s);
    expect((await ana({ action: "accept", use: ["file:prices.txt"] })).ok).toBe(true);
    expect((await s.as("ana")({ action: "list" })).text).toContain("files: prices.txt");
    expect((await s.as("adm")({ action: "list" })).text).not.toContain("prices");
    expect(s.lines.find(([, key]) => key === "reads")![2]).toMatchObject({ files: ["prices.txt"] });
    s.at.personalBots.clear();
    expect((await ana({ action: "limit", use: ["file:prices.txt"] })).ok).toBe(false);
  });

  it("changes nothing when the file cannot be released", async () => {
    const s = pointing(), ana = await asked(s);
    const refused = await ana({ action: "accept", use: ["file:/etc/passwd"] });
    expect(refused).toMatchObject({ ok: false });
    expect(refused.text).toMatch(/file/i);
    expect(s.store.list()[0]).toMatchObject({ grantedBy: null, released: {} });
  });
});


// Q863 (L6g): who manages a shared bot points files of that bot, talking with it; nothing else of it is released.
describe("releasing files of a shared bot (2026-12-13-14, L6g)", () => {
  const POINTED = { name: "terms.txt", path: "/billing/terms.txt" };
  async function invited() {
    const s = server({ pointFile: ({ botId }, path) => (botId === "billing" && path === "terms.txt" ? POINTED : null) });
    await s.as("ana")({ action: "invite", with: "billing" });
    const talking = (person: string, botId: string, args: Record<string, unknown>) => {
      s.as(person);
      return createLinkTool(s.deps).run({ botId, threadId: `${person}-chat`, generation: "g" }, { link: "l1", ...args });
    };
    return { ...s, talking };
  }

  it("is for who manages it, from a conversation with that bot, and only files", async () => {
    const s = await invited();
    expect(await s.talking("adm", "ana-bot", { action: "accept", use: ["file:terms.txt"] })).toMatchObject({ ok: false });
    for (const use of [["memory"], ["gmail"], ["file:terms.txt", "googlecalendar"]]) {
      expect(await s.talking("adm", "billing", { action: "accept", use })).toMatchObject({ ok: false });
    }
    expect(s.store.get("l1")).toMatchObject({ released: {} });
    expect(await s.talking("adm", "billing", { action: "accept", use: ["file:terms.txt"] })).toMatchObject({ ok: true });
    expect(s.store.get("l1")).toMatchObject({ mode: "granted", released: { files: [POINTED] } });
    expect(s.lines.find(([, key]) => key === "reads")![2]).toMatchObject({ files: ["terms.txt"], shared: true });
    // The asking side is told neither names nor paths.
    expect((await s.talking("ana", "ana-bot", { action: "list" })).text).not.toContain("terms");
  });
});

describe("a deleted bot's links", () => {
  it("are ended and kept, and only the other side is told", () => {
    const at = server();
    at.store.insert(linkRecord({ id: "asks", from: { kind: "bot", id: "billing" }, to: { kind: "person", id: "bruno" } }));
    at.store.insert(linkRecord({ id: "asked", from: { kind: "person", id: "ana" }, to: { kind: "bot", id: "billing" }, requestedBy: "ana", grantedBy: null, state: "pending" }));
    at.store.insert(linkRecord({ id: "over", from: { kind: "bot", id: "billing" }, to: { kind: "person", id: "ana" }, state: "ended", endedBy: "ana", endedAt: 5 }));
    expect(at.tool.botGone("billing", "Billing")).toBe(true);
    expect(["asks", "asked"].map((id) => at.store.get(id))).toMatchObject([{ state: "ended", endedBy: null, endedAt: 1_000 }, { state: "ended", endedBy: null, endedAt: 1_000 }]);
    expect(at.store.get("over")).toMatchObject({ endedBy: "ana", endedAt: 5 });
    expect([...at.told].sort()).toEqual([["ana", "ended", { name: "Billing" }], ["bruno", "ended", { name: "Billing" }]]);
    expect(at.tool.botGone("billing", "Billing")).toBe(false);
  });
});

describe("between two people's own agents (U5)", () => {
  it("is born telling only, takes asking, and explains why work and releasing are not there", () => {
    const at = server();
    at.as("ana")({ action: "invite", with: "bruno@acme.test" });
    expect(at.store.get("l1")).toMatchObject({ can: ["notify"] });
    expect(at.as("ana")({ action: "invite", with: "adm@acme.test", can: ["work"] })).toMatchObject({ ok: false, text: expect.stringMatching(/reply none/) });
    expect(at.as("bruno")({ action: "accept", link: "l1", use: ["memory"] })).toMatchObject({ ok: false, text: expect.stringMatching(/reply none/) });
    expect(at.as("bruno")({ action: "accept", link: "l1", can: ["notify", "ask"] })).toMatchObject({ ok: true });
    expect(at.as("bruno")({ action: "limit", link: "l1", can: ["work"] })).toMatchObject({ ok: false, text: expect.stringMatching(/reply none/) });
    expect(at.store.get("l1")).toMatchObject({ can: ["notify", "ask"], released: {} });
  });

  it("is still asked and answered by a shared bot as before", () => {
    const at = server();
    at.as("ana")({ action: "invite", with: "billing" });
    expect(at.store.get("l1")).toMatchObject({ can: ["ask"] });
  });
});

describe("a link of the administration, in conversation", () => {
  const administered = () => {
    const at = server();
    at.store.insert(linkRecord({ origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm", adminBy: "adm", adminAt: 1 }));
    return at;
  };

  // What gives or gives back is done where it says first what changes (the Links window).
  const ON_THE_MAP = "This link belongs to the administration. To widen, take over or resume it, use Links, on the map, which shows what changes before you confirm.";
  it.each([
    ["widen", { action: "limit", days: 90 }, { expiresAt: 1 + 10 * 86_400_000 }],
    ["take over", { action: "accept" }, { grantedBy: "ana" }],
    ["resume", { action: "resume" }, { toPausedBy: "adm" }],
  ] as const)("sends who administers to the map to %s it, a side of it or not", (_what, asked, over) => {
    const at = server();
    at.store.insert(linkRecord({ origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm", adminBy: "adm", adminAt: 1, ...over }));
    const before = at.store.get("l1");
    expect(at.as("adm")({ ...asked, link: "l1" })).toEqual({ ok: false, text: ON_THE_MAP });
    expect(at.store.get("l1")).toEqual(before);
    // Who does not administer is told whose it is, never where to change it.
    expect(at.as("bruno")({ ...asked, link: "l1" }).text).not.toBe(ON_THE_MAP);
    expect(at.store.get("l1")).toEqual(before);
  });

  // Delegation of 2026-12-31: the bot of who administers reaches them to narrow, on either side or not.
  it.each([["pause", {}], ["limit", { days: 1 }], ["end", {}]] as const)("lets who administers %s it from the bot, on neither side, and no other link nor person", (action, terms) => {
    const at = administered();
    // Another, agreed between two people: none of the administrator's business.
    at.store.insert(linkRecord({ id: "l2", from: { kind: "person", id: "bruno" }, to: { kind: "person", id: "ana" }, grantedBy: "ana" }));
    const listed = at.as("adm")({ action: "list" }).text;
    expect([listed.includes("l1:"), listed.includes("l2:")]).toEqual([true, false]);
    expect(at.as("adm")({ action, link: "l2", ...terms })).toMatchObject({ ok: false, text: expect.stringContaining("no such link") });
    at.at.admins = new Set();
    expect(at.as("adm")({ action: "list" }).text, "nor listed to who does not administer").not.toContain("l1:");
    expect(at.as("adm")({ action, link: "l1", ...terms }), "who does not administer").toMatchObject({ ok: false, text: expect.stringContaining("no such link") });
    at.at.admins = new Set(["adm"]);
    const answer = at.as("adm")({ action, link: "l1", ...terms });
    expect(answer.ok).toBe(true);
    // Terms alone: nothing of what passed over it.
    expect(answer.text).toMatch(action === "end" ? /^Undone\.$/ : /^l1: .* asks .* \| can: [a-z, ]+ \| [^\n]*made by the administration$/);
  });

  // With no number kept, the link holds the installation's: above that is more, whoever asks and however it is written.
  it.each([[null, 5], [9, 10]] as const)("takes rounds above what holds (default %s) as widening, from who administers and from the asking side", (kept, more) => {
    const holds = kept ?? 4;
    const at = administered();
    if (kept !== null) at.store.setRounds(kept);
    expect(at.as("adm")({ action: "limit", link: "l1", rounds: more })).toEqual({ ok: false, text: ON_THE_MAP });
    expect(at.as("adm")({ action: "limit", link: "l1", rounds: 100 })).toEqual({ ok: false, text: ON_THE_MAP });
    expect(at.store.get("l1")?.maxRounds).toBeNull();
    // Up to what holds narrows nothing and widens nothing.
    expect(at.as("adm")({ action: "limit", link: "l1", rounds: holds }).ok).toBe(true);
    const agreed = server();
    if (kept !== null) agreed.store.setRounds(kept);
    agreed.store.insert(linkRecord({ grantedBy: "bruno" }));
    expect(agreed.as("ana")({ action: "limit", link: "l1", rounds: more }).ok, "the asking side").toBe(false);
    expect(agreed.store.get("l1")?.maxRounds).toBeNull();
    expect(agreed.as("ana")({ action: "limit", link: "l1", rounds: 2 }).ok).toBe(true);
  });

  it("is listed as such to both its sides", () => {
    const at = administered();
    for (const who of ["ana", "bruno"]) expect(at.as(who)({ action: "list" }).text).toMatch(/l1: .* \| made by the administration/);
  });

  it("refuses the owner an end, saying why", () => {
    const at = administered();
    expect(at.as("bruno")({ action: "end", link: "l1" })).toMatchObject({ ok: false, text: expect.stringContaining("the administration's") });
    expect(at.store.get("l1")?.state).toBe("active");
  });

  // Who administers is on neither side: each of the two people hears of what was done.
  it.each(["changed", "paused", "ended"] as const)("tells both sides when who administers %s it", (news) => {
    const at = administered();
    at.tool.announce("adm", at.store.get("l1")!, news);
    expect(at.told.map(([person]) => person).sort()).toEqual(["ana", "bruno"]);
    expect(at.told.map(([, said]) => said)).toEqual([news, news]);
  });

  // A name left out is the recipient's own bot, which the server names.
  it("tells each side of its making who did it, what passes and that it may ask for it to be removed", () => {
    const at = administered();
    at.tool.announce("adm", at.store.get("l1")!, "added");
    expect(at.told).toEqual([
      ["bruno", "administered", { name: "Adm", can: ["ask"], from: "Ana Souza" }],
      ["ana", "administeredOwn", { name: "Adm", can: ["ask"], to: "Bruno Lima" }],
    ]);
  });

  it("tells the reader of a group asked, and who answers for the group that asks", () => {
    const at = server();
    const end = (id: string) => ({ kind: "group" as const, id, scope: "bots-coordinator" as const });
    at.store.insert(linkRecord({ from: end("finance"), to: end("sales"), origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm" }));
    at.at.leads = new Map([["finance", "ana"], ["sales", "bruno"]]);
    at.tool.announce("adm", at.store.get("l1")!, "added");
    expect(at.told).toEqual([
      ["bruno", "administeredGroup", { name: "Adm", can: ["ask"], from: "Finance", to: "Sales" }],
      ["ana", "administeredGroups", { name: "Adm", can: ["ask"], from: "Finance", to: "Sales" }],
    ]);
  });

  // The same from a conversation with the bot: the news says the administrator did it, never the bot.
  it.each([["pause", "paused"], ["end", "ended"], ["limit", "changed"]] as const)("tells both sides, in who administers' name, of a %s asked of the bot", (action, news) => {
    const at = server();
    at.store.insert(linkRecord({ from: { kind: "bot", id: "billing" }, to: { kind: "person", id: "bruno" }, origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm", adminBy: "adm", adminAt: 1 }));
    at.at.managers = new Set(["adm", "ana"]);
    expect(at.as("adm")({ action, link: "l1", ...(action === "limit" ? { days: 1 } : {}) })).toMatchObject({ ok: true });
    expect(at.told.map(([person, said, params]) => [person, said, params.name]).sort()).toEqual([["ana", news, "Adm"], ["bruno", news, "Adm"]]);
  });

  // Whom the recipient does not find on the map goes unnamed; the ends never, since their list of links names them.
  it("names who administers only to who finds them, and each end as that side's list does", () => {
    const at = server({ seesPerson: () => false, sees: () => false });
    at.store.insert(linkRecord({ from: { kind: "bot", id: "billing" }, origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm" }));
    at.at.managers = new Set(["adm", "ana"]);
    at.tool.announce("adm", at.store.get("l1")!, "added");
    expect(at.told).toEqual([
      ["bruno", "administered", { name: { unseen: "administration" }, can: ["ask"], from: "Billing" }],
      ["ana", "administeredOwn", { name: { unseen: "administration" }, can: ["ask"], from: "Billing", to: "Bruno Lima" }],
    ]);
    for (const [person, , params] of at.told) {
      const listed = at.as(person)({ action: "list" }).text;
      for (const name of [params.from, params.to]) if (name !== undefined) expect(listed, `${person}: ${String(name)}`).toContain(name === "Bruno Lima" && person === "bruno" ? "you" : String(name));
    }
  });

  it("asks a removal in the name of who asks, or of a person the administrator does not find", () => {
    const at = server({ seesPerson: () => false });
    at.store.insert(linkRecord({ origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm" }));
    at.as("bruno")({ action: "ask_removal", link: "l1" });
    expect(at.told).toEqual([["adm", "removalAsked", { name: { unseen: "person" }, from: "Ana Souza", to: "Bruno Lima" }]]);
  });

  it("tells who answers for a group whose bots may now ask a person", () => {
    const at = server();
    at.store.insert(linkRecord({ from: { kind: "group", id: "finance", scope: "bots-coordinator" }, origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm" }));
    at.at.leads = new Map([["finance", "ana"]]);
    at.tool.announce("adm", at.store.get("l1")!, "added");
    expect(at.told).toEqual([
      ["bruno", "administered", { name: "Adm", can: ["ask"], from: "Finance" }],
      ["ana", "administeredFromGroup", { name: "Adm", can: ["ask"], from: "Finance", to: "Bruno Lima" }],
    ]);
  });

  it("takes a side's ask to remove it to who made it, once, and changes nothing", () => {
    const at = administered();
    expect(at.as("bruno")({ action: "ask_removal", link: "l1" })).toMatchObject({ ok: true });
    expect(at.told).toEqual([["adm", "removalAsked", { name: "Bruno Lima", from: "Ana Souza", to: "Bruno Lima" }]]);
    expect(at.as("ana")({ action: "ask_removal", link: "l1" })).toMatchObject({ ok: false, text: expect.stringContaining("already") });
    expect(at.told).toHaveLength(1);
    expect(at.store.get("l1")).toMatchObject({ state: "active", toPausedBy: null, fromPausedBy: null });
  });

  it("takes the ask to another administrator when who made it no longer is one", () => {
    const at = administered();
    at.at.admins = new Set(["carla"]);
    at.deps.people = () => [...people, { id: "carla", name: "Carla", email: "carla@acme.test" }];
    expect(at.as("bruno")({ action: "ask_removal", link: "l1" })).toMatchObject({ ok: true });
    expect(at.told.map(([person]) => person)).toEqual(["carla"]);
  });

  it("refuses the ask from a bot that is not of the link, and from who is not a side", () => {
    const at = administered();
    // Bruno's own conversation with a bot that is neither an end of the link nor theirs.
    expect(at.tool.run({ botId: "billing", threadId: "bruno-chat", generation: "g" }, (at.as("bruno"), { action: "ask_removal", link: "l1" }))).toMatchObject({ ok: false });
    at.at.personalBots.set("stock", "carla");
    expect(at.tool.run({ botId: "stock", threadId: "carla-chat", generation: "g" }, (at.as("carla" as never), { action: "ask_removal", link: "l1" }))).toMatchObject({ ok: false });
    expect(at.told).toEqual([]);
  });

  it("has nothing to ask on a link the two sides agreed", () => {
    const at = server();
    at.store.insert(linkRecord());
    expect(at.as("bruno")({ action: "ask_removal", link: "l1" })).toMatchObject({ ok: false });
    expect(at.told).toEqual([]);
  });
});
