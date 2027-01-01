import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { MessengerPermission, StartWay } from "../../shared/messengers.ts";
import type { MessengerChannel } from "../identity/messengers.ts";
import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { MessengerAbilities } from "./driver.ts";
import { createGate, type Purpose } from "./gate.ts";
import { testLink } from "./testing/link.ts";
import { PROFILES } from "./testing/profiles.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0)) end(); });

const REF = "r".repeat(43);
/** A conversation of Lia's with the bot `orders`, on a channel where everything is in order. */
function fixture({ kind = "direct", permissions = ["reply-direct"] as MessengerPermission[], can = PROFILES.free as MessengerAbilities } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-gate-")), store = openMessengers(dir);
  ends.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  store.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES ('k', 'c', ?, x'00', 1, 1)").run(REF);
  store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, owner, last_at) VALUES ('v', 'c', ?, ?, ?, x'00', 'orders', 1)").run(REF, kind, kind === "direct" ? "k" : null);
  const now = { changed: 0, on: true, linked: true, person: "lia" as string | null, matter: false, link: testLink({ permissions }), answers: ["orders"] as string[] | null | "unread" };
  const gate = createGate({ startWaits: () => null, uses: () => true,
    matter: (conversation, bot) => now.matter && conversation === "v" && bot === "orders",
    groups: { standing: () => { if (now.answers === "unread") throw new Error("unread"); return now.answers && { is: "active", mode: "called", bots: now.answers, readsSince: 1 }; } },
    store, blocks: createBlocks(store, () => "org/one"), service: () => ({ space: "one", can }), accountBefore: (_channel, at) => at <= now.changed, personOf: (_channel, space, ref) => space === "one" && ref === REF ? now.person : null,
    messengers: { channel: () => ({ id: "c", on: now.on } as MessengerChannel), linkFor: (_channel, bot) => now.linked && bot === "orders" ? now.link : null },
  });
  const may = (purpose: Purpose, more: { bot?: string; person?: string; answering?: number | null; written?: number; way?: StartWay } = { bot: "orders", person: "lia" }) => {
    const leave = gate.mayLeave({ conversation: "v", purpose, ...("way" in more || !["notify-user", "to-contact"].includes(purpose) ? {} : { way: "order" as const }), ...more });
    return leave.ok ? "yes" : leave.why;
  };
  return { ...gate, now, may, store, set: (what: string) => store.db.exec(`UPDATE conversations SET ${what}`), block: (why: string, at = 1) => why === "admin"
    ? store.db.prepare("INSERT INTO blocks (channel, ref, why, at) VALUES ('c', ?, 'admin', ?)").run(REF, at) : store.db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('org/one', ?, ?)").run(REF, at) };
}

describe("what may leave", () => {
  it.each([
    ["reply", "direct", "reply-direct"], ["question", "direct", "reply-direct"], ["notice", "direct", "reply-direct"], ["notify-user", "direct", "start-user"], ["to-contact", "direct", "write-contact"],
    ["reply", "group", "groups"], ["question", "group", "groups"], ["to-group", "group", "groups"],
  ] as const)("a %s in a %s asks for %s", (purpose, kind, permission) => {
    const others = (["reply-direct", "start-user", "write-contact", "groups", "media", "manage-group"] as const).filter((one) => one !== permission);
    const who = kind === "direct" ? undefined : { bot: "orders" };
    expect(fixture({ kind, permissions: [permission] }).may(purpose, who)).toBe("yes");
    expect(fixture({ kind, permissions: others }).may(purpose, who)).toBe("no-permission");
  });

  it("is started only by a way the link's rule gives, read as it is about to leave, and by none when nobody knows it", () => {
    const box = fixture({ permissions: ["reply-direct", "start-user", "write-contact"] }), who = { bot: "orders", person: "lia" };
    const ways = (purpose: Purpose) => (["order", "automation", "own", undefined] as const).map((way) => box.may(purpose, { ...who, way }) === "yes");
    for (const purpose of ["notify-user", "to-contact"] as const) {
      box.now.link = { ...box.now.link, start: null };
      expect(ways(purpose), "no rule").toEqual([true, false, false, false]);
      box.now.link = { ...box.now.link, start: { ways: ["automation", "own"], orders: "users", perDay: 1 } };
      expect(ways(purpose)).toEqual([false, true, true, false]);
      box.now.link = { ...box.now.link, start: { ways: [], orders: "users", perDay: 1 } };
      expect(ways(purpose)).toEqual([false, false, false, false]);
    }
    expect(ways("reply"), "an answer starts nothing").toEqual([true, true, true, true]);
  });

  it("is refused by the first that is wrong: channel, link, permission, block, owner", () => {
    const box = fixture();
    box.set("owner = 'press'");
    expect(box.may("reply")).toBe("not-owner");
    box.block("admin");
    expect(box.may("reply")).toBe("blocked");
    box.now.link = { ...box.now.link, permissions: [] };
    expect(box.may("reply")).toBe("no-permission");
    box.now.linked = false;
    expect(box.may("reply")).toBe("no-link");
    box.now.on = false;
    expect(box.may("reply")).toBe("channel-off");
  });

  it("is not what the service cannot do, whatever the link says", () => {
    expect(fixture({ permissions: ["write-contact"], can: { ...PROFILES.replies, replyWindowMs: 1_000 } }).may("to-contact", { bot: "orders" })).toBe("no-permission");
  });

  it("goes to the person it was written for, and to no one else on that phone", () => {
    const box = fixture();
    box.now.person = null;
    expect(box.may("reply")).toBe("not-linked");
    box.now.person = "bo";
    expect(box.may("reply")).toBe("not-linked");
    expect(box.may("reply", { bot: "orders" }), "written to a stranger, who became someone").toBe("yes");
    box.now.link = { ...box.now.link, strangers: false };
    expect(box.may("reply", { bot: "orders" })).toBe("no-permission");
  });

  describe("to who asked not to be written to", () => {
    const EVERY = ["reply", "question", "notice", "notify-user", "to-contact"] as const;
    const asked = (more: object, who: { person?: string } = { person: "lia" }) => {
      const box = fixture({ permissions: ["reply-direct", "start-user", "write-contact"] });
      if (who.person === undefined) box.now.person = null;
      box.block("asked", 100);
      return EVERY.map((one) => box.may(one, { bot: "orders", ...who, ...more }));
    };

    it.each([["a user", { person: "lia" }], ["a contact", {}]])("is only what answers what they wrote after it, for %s", (_who, who) => {
      expect(asked({ answering: 101 }, who)).toEqual(["yes", "yes", "yes", "asked", "asked"]);
      for (const answering of [99, 100, null, undefined]) expect(asked({ answering }, who), String(answering)).toEqual(EVERY.map(() => "asked"));
    });

    it("is also the server's own word on the very message that asked, and on none before it", () => {
      const box = fixture();
      box.block("asked", 100);
      expect([99, 100, 101, null].map((answering) => box.may("notice", { answering }))).toEqual(["asked", "yes", "yes", "asked"]);
    });
  });

  it("is nothing to who an administrator blocked, whatever they write", () => {
    const box = fixture({ permissions: ["reply-direct", "start-user", "write-contact"] });
    box.block("admin");
    expect(box.may("reply", { bot: "orders", person: "lia", answering: 5 })).toBe("blocked");
    expect(box.may("notice", { answering: 5 })).toBe("blocked");
  });

  describe("again, when whoever it went to could not read it", () => {
    const went = (box: ReturnType<typeof fixture>, id: string, at: number, purpose = "reply", answering: number | null = at, person = "lia") =>
      box.store.db.prepare("INSERT INTO outbox (id, conversation, purpose, bot, person, answering, state, created_at, due_at, settled_at) VALUES (?, 'v', ?, 'orders', ?, ?, 'sent', ?, ?, ?)").run(id, purpose, person, answering, at, at, at);

    it("is what went from this channel to who it was for", () => {
      const box = fixture();
      went(box, "one-two", 50);
      went(box, "news", 50, "notify-user");
      expect(["one-two-0", "one-two-3", "news-0"].map((id) => box.mayResend("c", id))).toEqual([true, true, true]);
      for (const id of ["other-0", "one-two", "one-0", "", "one-two-x"]) expect(box.mayResend("c", id), id).toBe(false);
      expect(box.mayResend("another", "one-two-0")).toBe(false);
      box.now.person = "bo";
      expect(box.mayResend("c", "one-two-0")).toBe(false);
    });

    it("is only an answer once they asked for no more, from before or after, and nothing at all to who is blocked", () => {
      const box = fixture();
      went(box, "before", 99);
      went(box, "after", 101);
      went(box, "news", 99, "notify-user");
      went(box, "woken", 99, "question", null);
      box.block("asked", 100);
      expect(["before-0", "after-0", "news-0", "woken-0"].map((id) => box.mayResend("c", id))).toEqual([true, true, false, false]);
      box.block("admin");
      expect(box.mayResend("c", "after-0")).toBe(false);
    });
  });

  it("starts a conversation nobody has, and answers in none", () => {
    const box = fixture({ permissions: ["reply-direct", "start-user"] });
    box.set("owner = NULL");
    expect(box.may("notify-user")).toBe("yes");
    expect(box.may("reply")).toBe("not-owner");
  });

  it("is a word of the server's own, with no bot, on any channel that is on", () => {
    const box = fixture({ permissions: [] });
    box.set("owner = NULL");
    box.now.linked = false;
    expect(box.may("notice", {})).toBe("yes");
    expect(box.may("reply", {})).toBe("no-link");
  });

  it("is nothing in a group nobody decided on", () => {
    const box = fixture({ kind: "group", permissions: ["groups"] });
    for (const none of [null, "unread" as const]) {
      box.now.answers = none;
      for (const purpose of ["reply", "question", "notice", "to-group"] as const) expect(box.may(purpose, { bot: "orders" }), purpose).toBe("no-permission");
      expect(box.may("notice", {}), "nor a word of the server's own").toBe("no-permission");
    }
  });

  it("is, in a group, of a bot that is let into it now, whatever the group was before", () => {
    const box = fixture({ kind: "group", permissions: ["groups"] });
    box.set("pending = 1, owner = NULL");
    expect([box.may("reply", { bot: "orders" }), box.may("notice", {})]).toEqual(["yes", "yes"]);
    box.now.answers = ["press"];
    expect(box.may("reply", { bot: "orders" })).toBe("no-permission");
    box.now.answers = [];
    expect(box.may("notice", {}), "nobody is let into it").toBe("no-permission");
  });

  it("is never in a group for one person, whoever they are", () => {
    expect(fixture({ kind: "group", permissions: ["groups"] }).may("reply", { bot: "orders", person: "lia" })).toBe("not-linked");
  });

  it("is nothing in a group while the server does not say how groups stand", () => {
    const { store } = fixture({ kind: "group" }), gate = createGate({
      store, blocks: createBlocks(store, () => "org/one"), service: () => ({ space: "one", can: PROFILES.free }), accountBefore: () => false, personOf: () => null, startWaits: () => null, uses: () => true,
      messengers: { channel: () => ({ id: "c", on: true } as MessengerChannel), linkFor: () => testLink({ permissions: ["groups"] }) },
    });
    expect(gate.mayLeave({ conversation: "v", purpose: "reply", bot: "orders" })).toEqual({ ok: false, why: "no-permission" });
  });
});

it("nothing written for the account the channel had before leaves by the one it has now, nor goes again", () => {
  const { now, may, store, mayResend } = fixture();
  store.db.exec("INSERT INTO outbox (id, conversation, purpose, state, created_at, due_at) VALUES ('old', 'v', 'reply', 'sent', 5, 5), ('new', 'v', 'reply', 'sent', 6, 6)");
  now.changed = 5;
  expect([may("reply", { bot: "orders", person: "lia", written: 5 }), may("notice", { written: 5 }), may("reply", { bot: "orders", person: "lia", written: 6 })]).toEqual(["other-account", "other-account", "yes"]);
  expect([mayResend("c", "old-0"), mayResend("c", "new-0")]).toEqual([false, true]);
});

describe("what a bot says first in a group", () => {
  const said = { conversation: "v", purpose: "to-group" as const, bot: "orders", message: "initiative", written: 5 };

  it("leaves only when the pace says so, and never where nothing says", () => {
    const box = fixture({ kind: "group", permissions: ["groups"] });
    expect(box.mayLeave(said)).toEqual({ ok: false, why: "no-permission" });
    const gate = (answer: ReturnType<NonNullable<Parameters<typeof createGate>[0]["initiative"]>>) => createGate({
      startWaits: () => null, uses: () => true, store: box.store, blocks: createBlocks(box.store, () => "org/one"), service: () => ({ space: "one", can: PROFILES.free }), accountBefore: () => false, personOf: () => null,
      groups: { standing: () => ({ is: "active", mode: "acts", bots: ["orders"], readsSince: 1 }) }, initiative: (group, written) => (group === "v" && written === 5 ? answer : { why: "no-permission", at: null }),
      messengers: { channel: () => ({ id: "c", on: true } as MessengerChannel), linkFor: () => box.now.link },
    });
    expect(gate(null).mayLeave(said).ok).toBe(true);
    expect(gate({ why: "paced", at: 9 }).mayLeave(said)).toEqual({ ok: false, why: "paced", at: 9 });
    expect(gate({ why: "no-permission", at: null }).mayLeave(said)).toEqual({ ok: false, why: "no-permission" });
    expect(gate({ why: "no-permission", at: null }).mayLeave({ ...said, message: "presentation-acts" }).ok).toBe(true);
  });

  it("does not say it reads where it was since told to answer only who calls", () => {
    const box = fixture({ kind: "group", permissions: ["groups"] });
    expect(box.mayLeave({ ...said, message: "presentation" })).toEqual({ ok: false, why: "no-permission" });
    expect(box.mayLeave({ ...said, message: "presentation-acts" })).toEqual({ ok: false, why: "no-permission" });
    expect(box.mayLeave({ ...said, message: undefined }).ok, "what else the server says there still goes").toBe(true);
  });

  it("says there only the presentation of the mode the group is in now", () => {
    const box = fixture({ kind: "group", permissions: ["groups"] });
    for (const [mode, mine, other] of [["follows", "presentation", "presentation-acts"], ["acts", "presentation-acts", "presentation"]] as const) {
      const gate = createGate({
        startWaits: () => null, uses: () => true, store: box.store, blocks: createBlocks(box.store, () => "org/one"), service: () => ({ space: "one", can: PROFILES.free }), accountBefore: () => false, personOf: () => null,
        groups: { standing: () => ({ is: "active", mode, bots: ["orders"], readsSince: null }) }, messengers: { channel: () => ({ id: "c", on: true } as MessengerChannel), linkFor: () => box.now.link },
      });
      expect(gate.mayLeave({ ...said, message: mine }).ok, mode).toBe(true);
      expect(gate.mayLeave({ ...said, message: other }), mode).toEqual({ ok: false, why: "no-permission" });
    }
  });
});

it("answers someone unknown, where the link takes none, only while this bot has a matter open there", () => {
  const box = fixture({ permissions: ["reply-direct"] });
  box.now.person = null;
  box.now.link = testLink({ permissions: ["reply-direct"], strangers: false });
  expect(box.mayLeave({ conversation: "v", purpose: "reply", bot: "orders" })).toEqual({ ok: false, why: "no-permission" });
  box.now.matter = true;
  for (const purpose of ["reply", "question", "notice"] as const) expect(box.mayLeave({ conversation: "v", purpose, bot: "orders" }), purpose).toMatchObject({ ok: true });
});
