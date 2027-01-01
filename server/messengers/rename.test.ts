import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MessengerChannel, MessengerLink } from "../identity/messengers.ts";
import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { MessengerAbilities, MessengerConnection, Outgoing, Sender } from "./driver.ts";
import { createGate } from "./gate.ts";
import { createOutbox, type Outcome, type OutItem } from "./outbox.ts";
import { openSender, sealSender } from "./sender.ts";
import { createRename } from "./rename.ts";
import { testLink } from "./testing/link.ts";
import { PROFILES } from "./testing/profiles.ts";
import { createWho } from "./who.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const ends: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

/** `people`: who is linked and which changes wait for a yes, as identity.db would keep them. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-rename-"));
  let store = openMessengers(dir), ids = 0;
  const linked: Record<string, string> = { lia: "lia" }, open = new Map<string, { from: string; to: Sender; person: string; at: number }>(), asked: string[] = [], logged: string[] = [];
  const ref = (id: string) => store.refOf("one", id);
  const personOf = (_channel: string, _space: string, one: string) => [...open.values()].some(({ from, to }) => one === ref(from) || one === ref(to.id)) ? null : Object.entries(linked).find(([id]) => ref(id) === one)?.[1] ?? null;
  const fail = { at: "" };
  const step = (name: string) => { if (fail.at === name) { fail.at = ""; throw new Error("the server stopped here"); } };
  const people = {
    renamed(_channel: string, from: string, to: Sender): string | null {
      const person = open.get(to.id)?.person ?? linked[from] ?? null;
      if (person) open.set(to.id, { from, to, person, at: Date.now() });
      step("identity");
      return person;
    },
    askRename(_channel: string, id: string): boolean { step("ask"); if (asked.includes(id)) return false; asked.push(id); return true; },
    openRenames: () => [...open.values()].map(({ from, to, person }) => ({ channel: "c", fromRef: ref(from), to, person })),
    expireRenames: () => [...open].filter(([, one]) => one.at <= Date.now() - DAY).map(([id, one]) => { open.delete(id); delete linked[one.from]; return { channel: "c", toRef: ref(id) }; }),
  };
  const who = () => createWho({ store, spaceOf: () => "one", personOf: () => null });
  const from = (id: string, at = Date.now()) => who().conversationOf("c", { is: "message", id: `m${++ids}`, at, conversation: { id, kind: "direct" }, from: { id, name: id.toUpperCase() }, text: "hi", forwarded: false, mentioned: false, ownNumber: false });
  const link: MessengerLink = testLink({ id: "orders", to: { bot: "orders" }, permissions: ["reply-direct", "start-user"], default: true });
  const sent: Outgoing[] = [], outcomes: Outcome[] = [], now = { up: true }, woken: string[] = [];
  const connection = { send: async (message: Outgoing) => { sent.push(message); return { is: "sent", id: `s${++ids}` }; } } as unknown as MessengerConnection;
  const messengers = { channel: () => ({ id: "c", on: true } as MessengerChannel), linkFor: () => link };
  const can = PROFILES.replies as MessengerAbilities;
  const make = () => {
    const service = () => ({ space: "one", can }), blocks = createBlocks(store, () => "org/simulated");
    const gate = createGate({ startWaits: () => null, uses: () => true, store, blocks, messengers, service, personOf, accountBefore: () => false });
    const outbox = createOutbox({ store, gate, service, connectionOf: () => now.up ? connection : null, signatureOf: () => null, webOf: () => null, language: () => "en", log: (line) => { logged.push(line); }, fileOf: () => null });
    outbox.onOutcome((one) => { outcomes.push(one); });
    const rename = createRename({ store, spaceOf: () => "one", people, outbox, wake: (conversation) => { woken.push(conversation); }, log: (line) => { logged.push(line); } });
    return { blocks, outbox, rename };
  };
  let made = make();
  const lia = from("lia");
  store.db.prepare("UPDATE conversations SET owner = 'orders' WHERE id = ?").run(lia);
  ends.push(() => { made.rename.close(); void made.outbox.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  return {
    lia, from, ref, linked, open, asked, sent, outcomes, logged, now, fail, woken,
    get store() { return store; }, get blocks() { return made.blocks; }, get outbox() { return made.outbox; }, get rename() { return made.rename; },
    change: (to = "lia2", was = "lia") => made.rename.renamed("c", was, { id: to, phone: "+5511987654321" }),
    send: (text: string, more: Partial<OutItem> = {}) => made.outbox.enqueue({ conversation: lia, purpose: "reply", bot: "orders", person: "lia", text, ...more }),
    /** The person said yes: the link moves, as identity.db does it. */
    yes(to = "lia2") { const one = open.get(to)!; open.delete(to); delete linked[one.from]; linked[to] = one.person; made.rename.answered("c", ref(to)); },
    no(to = "lia2") { const one = open.get(to)!; open.delete(to); delete linked[one.from]; made.rename.answered("c", ref(to)); },
    texts: () => sent.map(({ text }) => text), to: () => sent.map(({ conversation }) => conversation), whys: () => outcomes.map((one) => one.why ?? one.state),
    settle: (ms = 0) => vi.advanceTimersByTimeAsync(ms),
    restart() { made.rename.close(); void made.outbox.close(); store.close(); store = openMessengers(dir); made = make(); made.rename.resume(); made.outbox.resume(); },
    all: (table: string) => store.db.prepare(`SELECT * FROM ${table}`).all(),
    left: () => Number(store.db.prepare("SELECT count(*) AS n FROM outbox WHERE sealed IS NOT NULL").get()!.n),
  };
}

describe("a contact the service says has another id now", () => {
  it("keeps their conversation, its owner, their block and their stop", () => {
    const box = fixture(), had = box.all("conversations")[0]!;
    box.blocks.block("c", String(had.contact), "asked", null);
    box.blocks.block("c", String(had.contact), "admin", "admin");
    expect(box.change()).toBe("moved");
    expect(box.from("lia2")).toBe(box.lia);
    expect(box.all("conversations")).toHaveLength(1);
    expect(box.all("contacts")).toHaveLength(1);
    expect(box.all("conversations")[0]).toMatchObject({ owner: "orders", contact: had.contact });
    expect(box.blocks.standing("c", String(had.contact))).toEqual({ asked: expect.any(Number), admin: true });
    expect([box.blocks.about("c", box.ref("lia2")).admin, box.blocks.about("c", box.ref("lia")).admin]).toEqual([true, false]);
  });

  it.each([["a name", "Lia Souza", ["Lia Souza", false]], ["no name", undefined, ["Lia", true]], ["an empty name", "", ["Lia", true]]])("keeps the name said of them only while the service tells %s", (_, name, kept) => {
    const box = fixture(), row = box.all("contacts")[0]!, id = String(row.id);
    box.store.db.prepare("UPDATE contacts SET sealed = ? WHERE id = ?").run(sealSender(box.store, "contact", id, { id: "lia", name: "Lia", said: "order" }), id);
    box.rename.renamed("c", "lia", { id: "lia2", ...(name === undefined ? {} : { name }) });
    const sender = openSender(box.store, "contact", id, box.all("contacts")[0]!.sealed as Uint8Array)!;
    expect([sender.name, sender.said === "order"]).toEqual(kept);
  });

  it("answers to the new id", async () => {
    const box = fixture();
    delete box.linked.lia;
    box.change();
    box.send("hello", { person: undefined });
    await box.settle();
    expect(box.to()).toEqual(["lia2"]);
  });

  it("is joined to the contact of the new id when there is one, with the blocks of both and one owner", async () => {
    const box = fixture(), other = box.from("lia2");
    box.blocks.block("c", String(box.all("contacts").find((one) => one.ref === box.ref("lia"))!.id), "admin", "admin");
    expect(box.change()).toBe("joined");
    expect(box.all("contacts")).toHaveLength(1);
    expect(box.all("conversations").map(({ id, owner }) => ({ id, owner }))).toEqual([{ id: other, owner: "orders" }]);
    expect(box.blocks.standing("c", String(box.all("contacts")[0]!.id)).admin).toBe(true);
    expect(box.all("inbox")).toEqual([]);
  });

  it("leaves the bot the new one already had", () => {
    const box = fixture(), other = box.from("lia2");
    box.store.db.prepare("UPDATE conversations SET owner = 'billing' WHERE id = ?").run(other);
    box.change();
    expect(box.all("conversations").map(({ owner }) => owner)).toEqual(["billing"]);
  });

  it("takes what was queued and what waited to be read to the conversation it is joined to", async () => {
    const box = fixture(), other = box.from("lia2");
    delete box.linked.lia;
    box.store.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at, sealed) VALUES (?, ?, 1, 1, ?)").run(box.lia, box.ref("m"), new Uint8Array(1));
    box.now.up = false;
    box.send("one", { person: undefined });
    await box.settle();
    box.now.up = true;
    expect(box.change()).toBe("joined");
    await box.settle();
    expect([box.texts(), box.to()]).toEqual([["one"], ["lia2"]]);
    expect(box.all("inbox").map((one) => one.conversation)).toEqual([other]);
    expect(box.woken).toContain(other);
  });

  it("changes nothing when said again, or of an id nobody here has", () => {
    const box = fixture();
    box.change();
    const had = JSON.stringify([box.all("contacts").map(({ ref }) => ref), box.all("conversations").map(({ ref }) => ref)]);
    expect([box.change(), box.change("new", "nobody"), box.change("lia2", "lia2")]).toEqual(["same", "same", "same"]);
    expect(JSON.stringify([box.all("contacts").map(({ ref }) => ref), box.all("conversations").map(({ ref }) => ref)])).toBe(had);
  });
});

describe("what waits for someone whose id changed", () => {
  const waiting = () => {
    const box = fixture();
    box.now.up = false;
    box.send("one");
    box.send("two");
    box.change();
    box.now.up = true;
    box.outbox.changed("c");
    return box;
  };

  it("does not leave before their yes, and then leaves in order, to the new id", async () => {
    const box = waiting();
    await box.settle(HOUR);
    expect(box.texts()).toEqual([]);
    expect(box.asked).toEqual(["lia2"]);
    box.yes();
    await box.settle();
    expect(box.texts()).toEqual(["one", "two"]);
    expect(box.to()).toEqual(["lia2", "lia2"]);
    expect(box.all("held")).toEqual([]);
  });

  it.each(["no", "day"] as const)("fails after a %s, and its content is gone", async (end) => {
    const box = waiting();
    if (end === "no") box.no();
    await box.settle(end === "no" ? 0 : DAY - 1);
    if (end === "day") {
      expect(box.whys()).toEqual([]);
      await box.settle(1);
    }
    expect(box.whys()).toEqual(["not-linked", "not-linked"]);
    expect(box.texts()).toEqual([]);
    expect([box.left(), box.all("held").length]).toEqual([0, 0]);
  });

  it("goes on at once for a contact linked to nobody", async () => {
    const box = fixture();
    delete box.linked.lia;
    box.now.up = false;
    box.send("one", { person: undefined });
    box.change();
    box.now.up = true;
    box.outbox.changed("c");
    await box.settle();
    expect(box.texts()).toEqual(["one"]);
    expect(box.asked).toEqual([]);
  });

  it("does not stop what goes to others, or what is said to whoever writes meanwhile as someone unknown", async () => {
    const box = waiting();
    box.send("who are you?", { person: undefined, purpose: "notice", bot: undefined });
    await box.settle();
    expect(box.texts()).toEqual(["who are you?"]);
  });

  it("takes nothing new for the person while it waits", async () => {
    const box = waiting();
    box.send("three");
    await box.settle();
    expect(box.texts()).toEqual([]);
    expect(box.whys()).toEqual(["not-linked"]);
  });

  it("says no id and no phone in the log", async () => {
    const box = waiting();
    await box.settle(DAY);
    expect(box.logged.join("\n")).not.toMatch(/lia|9876/);
  });
});

describe("a server that stops in the middle of a change", () => {
  it.each(["identity", "move", "ask"] as const)("sends nothing to the unconfirmed id when cut at %s, and both the next start and the service saying it again end the same", async (at) => {
    for (const again of ["start", "service"] as const) {
      const box = fixture();
      box.now.up = false;
      box.send("one");
      if (at === "move") box.store.db.exec("CREATE TRIGGER cut BEFORE INSERT ON held BEGIN SELECT RAISE(ABORT, 'cut'); END");
      else box.fail.at = at;
      expect(() => box.change(), `${at} ${again}`).toThrow();
      box.store.db.exec("DROP TRIGGER IF EXISTS cut");
      box.now.up = true;
      if (again === "start") box.restart();
      else box.change();
      await box.settle(HOUR);
      expect(box.texts(), `${at} ${again}`).toEqual([]);
      expect([box.all("held").length, box.asked], `${at} ${again}`).toEqual([1, ["lia2"]]);
      expect(box.all("conversations")).toHaveLength(1);
      box.yes();
      await box.settle();
      expect([box.texts(), box.to()], `${at} ${again}`).toEqual([["one"], ["lia2"]]);
    }
  });
});

it("keeps who was ignored ignored under the new id", () => {
  const box = fixture();
  box.store.db.prepare("INSERT INTO left_ignored (channel, ref, at) VALUES ('c', ?, 1)").run(box.ref("lia"));
  box.change();
  box.yes();
  expect(box.all("left_ignored").map((row) => (row as { ref: string }).ref)).toEqual([box.ref("lia2")]);
});

describe("someone registered by their phone, once the service says their id", () => {
  const PHONE = "+5511955550101";
  const registered = (box: ReturnType<typeof fixture>) => createWho({ store: box.store, spaceOf: () => "one", personOf: () => null }).register("c", { id: PHONE, conversation: PHONE }, PHONE, "Rui", "adm").contact;
  const found = (box: ReturnType<typeof fixture>) => createWho({ store: box.store, spaceOf: () => "one", personOf: () => null }).contactByPhone("c", PHONE);
  const told = (box: ReturnType<typeof fixture>) => box.rename.renamed("c", PHONE, { id: "BR.9", phone: PHONE });

  it("is no longer marked, and is still found by the phone", () => {
    const box = fixture(), contact = registered(box);
    told(box);
    expect([box.all("provisional"), found(box)]).toEqual([[], contact]);
  });

  // Security: an admin's block of the number goes on to the id the service tells for it.
  it.each([["alone", false], ["joined to who had written by the new id", true]])("stays blocked where an administrator blocked whoever had the phone (%s)", (_case, wrote) => {
    const box = fixture(), who = createWho({ store: box.store, spaceOf: () => "one", personOf: () => null });
    who.conversationOf("c", { is: "delete", of: "x", id: "n", at: 1, conversation: { id: "BR.1", kind: "direct" }, from: { id: "BR.1", phone: PHONE } });
    const idOf = (id: string) => String(box.store.db.prepare("SELECT id FROM contacts WHERE ref = ?").get(box.ref(id))!.id);
    box.blocks.block("c", idOf("BR.1"), "admin", "adm");
    box.store.db.exec("DELETE FROM conversations; DELETE FROM contacts");
    registered(box);
    if (wrote) box.from("BR.9");
    told(box);
    expect(box.blocks.standing("c", idOf("BR.9")).admin).toBe(true);
    expect(box.blocks.about("c", box.ref("BR.9")).admin).toBe(true);
  });

  it("is the one already known by that id, with the phone, when they had written meanwhile", () => {
    const box = fixture();
    registered(box);
    box.from("BR.9");
    const theirs = String(box.store.db.prepare("SELECT id FROM contacts WHERE ref = ?").get(box.ref("BR.9"))!.id);
    told(box);
    expect([box.all("provisional"), found(box)]).toEqual([[], theirs]);
  });
});
