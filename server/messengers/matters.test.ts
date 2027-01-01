import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { openMessengers } from "./db.ts";
import { createMatters } from "./matters.ts";

let dir: string, store: ReturnType<typeof openMessengers>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-matters-")); store = openMessengers(dir);
  for (const [id, owner] of [["v", null], ["w", "sales"]] as const) store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, owner) VALUES (?, 'c', ?, 'direct', x'00', ?)").run(id, store.refOf("c", id), owner);
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

const PART = { conversation: "v", bot: "orders", person: "p_ana", thread: "t", title: "The part" };

it("is found again by who opened it, there, by its title, while it is open", () => {
  const matters = createMatters(store), id = matters.open(PART);
  expect(matters.find({ ...PART, title: " the  PART " })).toBe(id);
  for (const other of [{ person: "p_bia" }, { bot: "sales" }, { conversation: "w" }, { title: "Another" }]) expect(matters.find({ ...PART, ...other })).toBeNull();
  store.db.prepare("UPDATE matters SET closed_at = 1").run();
  expect(matters.find(PART)).toBeNull();
});

it("keeps its title sealed, and is gone when its start did not begin", () => {
  const matters = createMatters(store), id = matters.open(PART);
  expect(Buffer.from(store.db.prepare("SELECT sealed FROM matters").get()!.sealed as Uint8Array).includes("The part")).toBe(false);
  matters.drop(id);
  expect(store.db.prepare("SELECT 1 FROM matters").get()).toBeUndefined();
});

it("gives the conversation to the bot that writes only when no bot has it", () => {
  const matters = createMatters(store), owner = (id: string) => store.db.prepare("SELECT owner FROM conversations WHERE id = ?").get(id)!.owner;
  matters.began("v", "orders"); matters.began("w", "orders");
  expect([owner("v"), owner("w")]).toEqual(["orders", "sales"]);
});

it("knows who is told of what became of a message, also after a restart", () => {
  const matters = createMatters(store), id = matters.open(PART);
  store.db.prepare("INSERT INTO starts (id, channel, link, matter, way, by, out, fresh, at) VALUES ('s', 'c', 'l', ?, 'order', 'p_ana', 'out-1', 1, 1)").run(id);
  expect(createMatters(store).ofMessage("out-1")).toEqual({ thread: "t", person: "p_ana" });
  expect(matters.ofMessage("out-2")).toBeNull();
});

const DAY = 86_400_000;
/** A matter whose start left, `ago` before now. */
function begun(matters: ReturnType<typeof createMatters>, out: string, { ago = 0, state = "sent", ...of }: Partial<typeof PART> & { ago?: number; state?: string } = {}): string {
  const matter = { ...PART, ...of }, id = matters.open(matter), at = Date.now() - ago;
  store.db.prepare("UPDATE matters SET opened_at = ?, spoke_at = ? WHERE id = ?").run(at, at, id);
  store.db.prepare("INSERT INTO outbox (id, conversation, purpose, state, sent_ref, created_at, due_at) VALUES (?, ?, 'to-contact', ?, ?, ?, ?)").run(out, matter.conversation, state, store.refOf("out", out), at, at);
  store.db.prepare("INSERT INTO starts (id, channel, link, matter, way, by, out, fresh, at) VALUES (?, 'c', 'l', ?, 'order', ?, ?, 1, ?)").run(`s-${out}`, id, matter.person, out, at);
  return id;
}

it("is open for its bot and its conversation once its message is on the way, and not when it failed", () => {
  const matters = createMatters(store);
  matters.open({ ...PART, title: "Never started" });
  begun(matters, "o1", { state: "failed", title: "Did not go" });
  const id = begun(matters, "o2");
  expect(matters.openOf("v", "orders")).toEqual([{ id, title: "The part", person: "p_ana", thread: "t" }]);
  expect(matters.openOf("v", "sales")).toEqual([]);
  expect(matters.openOf("w", "orders")).toEqual([]);
});

it("closes seven days after the bot last spoke in it, unless it still owes something there", () => {
  const matters = createMatters(store), idle = begun(matters, "o1", { ago: 7 * DAY + 1, title: "Idle" }), owed = begun(matters, "o2", { ago: 30 * DAY, title: "Owed" }), fresh = begun(matters, "o3", { ago: 6 * DAY, title: "Fresh" });
  store.db.prepare("UPDATE matters SET owes = 1 WHERE id = ?").run(owed);
  expect(matters.openOf("v", "orders").map(({ id }) => id).sort()).toEqual([owed, fresh].sort());
  expect(store.db.prepare("SELECT why, closed_at IS NOT NULL AS closed FROM matters WHERE id = ?").get(idle)).toEqual({ why: "idle", closed: 1 });
  matters.spoke(fresh);
  expect(Number(store.db.prepare("SELECT spoke_at FROM matters WHERE id = ?").get(fresh)!.spoke_at)).toBeGreaterThan(Date.now() - DAY);
  matters.close(fresh, "done"); matters.close(fresh, "idle");
  expect(store.db.prepare("SELECT why FROM matters WHERE id = ?").get(fresh)!.why).toBe("done");
});

it("tells which matter an answer is of: the one quoted, the only one, or the person is asked", () => {
  const matters = createMatters(store);
  expect(matters.of("v", "orders")).toBeNull();
  const part = begun(matters, "o1", { ago: 1000 });
  expect(matters.of("v", "orders")).toBe(part);
  const bill = begun(matters, "o2", { title: "The bill" });
  expect(matters.of("v", "orders")).toBe("ask");
  expect(matters.of("v", "orders", store.refOf("out", "o1"))).toBe(part);
  expect(matters.of("v", "orders", store.refOf("out", "o2"))).toBe(bill);
  expect(matters.of("v", "orders", store.refOf("out", "something else"))).toBe("ask");
});

it("is taken to be the one they chose, until the bot writes to them about another", () => {
  const matters = createMatters(store), part = begun(matters, "o1", { ago: 2000 }), bill = begun(matters, "o2", { ago: 1000, title: "The bill" });
  const scope = () => matters.scope("v", "orders").map(({ id }) => id);
  expect(scope()).toEqual([bill, part]);
  matters.pick(part);
  expect(scope()).toEqual([part]);
  store.db.prepare("UPDATE matters SET spoke_at = ? WHERE id = ?").run(Date.now() + 1000, bill);
  expect(scope()).toEqual([bill, part]);
});

it("keeps sealed what waits for them to choose, and gives it up once", () => {
  const matters = createMatters(store);
  begun(matters, "o1", { ago: 2000 }); begun(matters, "o2", { title: "The bill" });
  expect(matters.held("v", "orders")).toBeNull();
  matters.hold("v", "orders", { ids: ["a"], choices: ["A"], at: 1, messages: [{ key: "k", at: 1, text: "SECRET-WORDS", forwarded: false, missed: false }] });
  for (const row of store.db.prepare("SELECT sealed FROM matters").all()) expect(Buffer.from(row.sealed as Uint8Array).includes("SECRET-WORDS")).toBe(false);
  expect(createMatters(store).held("v", "orders")).toMatchObject({ ids: ["a"], messages: [{ text: "SECRET-WORDS" }] });
  matters.unhold("v", "orders");
  expect(matters.held("v", "orders")).toBeNull();
});

it("closes at the word of who may, and what the bot concluded is still answered for a short while", () => {
  const matters = createMatters(store), done = begun(matters, "o1", { title: "Done" }), asked = begun(matters, "o2", { title: "Asked" });
  expect(matters.answers("v", "orders")).toBe(true);
  matters.close(asked, "asked");
  matters.close(done, "done");
  expect(matters.openOf("v", "orders")).toEqual([]);
  expect([matters.answers("v", "orders"), matters.answers("v", "sales")]).toEqual([true, false]);
  store.db.prepare("UPDATE matters SET closed_at = closed_at - ? WHERE id = ?").run(11 * 60_000, done);
  expect(matters.answers("v", "orders")).toBe(false);
});

it("stays open while the bot promised something there, until it writes it", () => {
  const matters = createMatters(store), id = begun(matters, "o1", { ago: 30 * DAY });
  store.db.prepare("UPDATE matters SET spoke_at = ? WHERE id = ?").run(Date.now(), id);
  matters.promise(id, true);
  store.db.prepare("UPDATE matters SET spoke_at = ? WHERE id = ?").run(Date.now() - 30 * DAY, id);
  expect(matters.openOf("v", "orders")).toHaveLength(1);
  matters.wrote(id, "Here it is.");
  expect(store.db.prepare("SELECT owes FROM matters").get()!.owes).toBe(0);
});

it("finds the open ones of a title that this person had this bot open, and nobody else's", () => {
  const matters = createMatters(store), mine = begun(matters, "o1", { title: "The part" });
  begun(matters, "o2", { person: "p_bia" });
  expect(matters.theirs("orders", "p_ana", " the  PART ")).toEqual([{ id: mine, conversation: "v" }]);
  expect(matters.theirs("sales", "p_ana", "The part")).toEqual([]);
  expect(matters.theirs("orders", "p_ana", "Another")).toEqual([]);
});

it("knows which matter each of their messages is of, also once it closed", () => {
  const matters = createMatters(store), part = begun(matters, "o1"), bill = begun(matters, "o2", { title: "The bill", person: "p_bia" });
  matters.bind(part, ["k1", "k2"]);
  matters.bind(bill, ["k3"]);
  expect(["k1", "k2", "k3", "k4"].map((key) => matters.ofLine("orders", key))).toEqual([part, part, bill, null]);
  expect(matters.ofLine("sales", "k1")).toBeNull();
  matters.close(part, "done");
  expect(createMatters(store).ofLine("orders", "k1")).toBe(part);
  expect(Buffer.from(store.db.prepare("SELECT sealed FROM matters WHERE id = ?").get(bill)!.sealed as Uint8Array).includes("k3")).toBe(false);
});

/** A start of this matter that is yet to leave, or that left, at `at`. */
function later(out: string, matter: string, at: number, state: "waiting" | "sent" = "waiting") {
  store.db.prepare("INSERT INTO outbox (id, conversation, purpose, state, created_at, due_at, settled_at) VALUES (?, 'v', 'to-contact', ?, 1, ?, ?)").run(out, state, at, state === "sent" ? at : null);
  store.db.prepare("INSERT INTO starts (id, channel, link, matter, way, by, out, fresh, at) VALUES (?, 'c', 'l', ?, 'order', 'p_ana', ?, 0, 1)").run(`s-${out}`, matter, out);
}
const why = (id: string) => store.db.prepare("SELECT why FROM matters WHERE id = ?").get(id)!.why;

it("takes back what was to leave later when it is closed by any reason, and nothing that leaves now or of another", () => {
  for (const reason of ["done", "asked", "stopped"] as const) {
    const taken: string[] = [], matters = createMatters(store, (out) => taken.push(out));
    const id = begun(matters, `${reason}-1`, { title: reason }), other = begun(matters, `${reason}-2`, { title: `${reason} other` });
    later(`${reason}-later`, id, Date.now() + DAY);
    later(`${reason}-now`, id, Date.now() - 1);
    later(`${reason}-theirs`, other, Date.now() + DAY);
    matters.close(id, reason); matters.close(id, reason);
    expect(taken, reason).toEqual([`${reason}-later`]);
  }
});

it("does not close by itself while something is to leave later, and counts the seven days from when it left", () => {
  const taken: string[] = [], matters = createMatters(store, (out) => taken.push(out)), id = begun(matters, "o1", { ago: 30 * DAY });
  later("o2", id, Date.now() + 10 * DAY);
  matters.openOf("v", "orders");
  expect([why(id), taken]).toEqual([null, []]);
  store.db.prepare("UPDATE outbox SET state = 'sent', due_at = ?, settled_at = ? WHERE id = 'o2'").run(Date.now() - 6 * DAY, Date.now() - 6 * DAY);
  matters.openOf("v", "orders");
  expect(why(id)).toBeNull();
  store.db.prepare("UPDATE outbox SET due_at = ?, settled_at = ? WHERE id = 'o2'").run(Date.now() - 7 * DAY - 1, Date.now() - 7 * DAY - 1);
  matters.openOf("v", "orders");
  expect(why(id)).toBe("idle");
});

it("closes every one whose person asked for no more, and says who is told of each that was on its way", () => {
  const matters = createMatters(store), mine = begun(matters, "o1"), untitled = begun(matters, "o2", { title: "", person: "p_bia" });
  const elsewhere = begun(matters, "o3", { conversation: "w", bot: "sales" }), failed = begun(matters, "o4", { state: "failed", title: "Did not go" });
  const own = begun(matters, "o5", { title: "Alone" });
  store.db.prepare("UPDATE matters SET way = 'own', by = NULL, thread = NULL WHERE id = ?").run(own);
  expect(matters.stopped((conversation) => conversation === "v")).toEqual([{ thread: "t", person: "p_bia", title: "" }, { thread: "t", person: "p_ana", title: "The part" }]);
  expect([mine, untitled, failed, own].map(why)).toEqual(["stopped", "stopped", "stopped", "stopped"]);
  expect(why(elsewhere)).toBeNull();
  expect(matters.stopped(() => true)).toEqual([{ thread: "t", person: "p_ana", title: "The part" }]);
  expect(matters.ofMessage("o1")).toEqual({ thread: "t", person: "p_ana", closed: "stopped" });
});

it("tells what a quoted message is of: what began it, what the bot answered and what they wrote, closed or not", () => {
  const matters = createMatters(store), part = begun(matters, "o1", { ago: 2000 }), bill = begun(matters, "o2", { ago: 1000, title: "The bill" });
  const ref = (name: string) => store.refOf("out", name);
  // An answer of the bot that left: its row of the outbox names the line of the web.
  store.db.prepare("INSERT INTO outbox (id, conversation, purpose, message, state, sent_ref, created_at, due_at) VALUES ('r1', 'v', 'reply', 'line-9', 'sent', ?, 1, 1)").run(ref("answer"));
  matters.bind(part, ["line-9", ref("theirs")]);
  for (const quoted of [ref("answer"), ref("theirs"), ref("o1")]) expect([matters.of("v", "orders", quoted), matters.ofQuoted("v", "orders", quoted)]).toEqual([part, part]);
  expect(matters.of("v", "orders", ref("o2"))).toBe(bill);
  expect(matters.ofQuoted("v", "orders", ref("nothing"))).toBeNull();
  expect([matters.ofQuoted("v", "sales", ref("o1")), matters.ofQuoted("w", "orders", ref("o1"))]).toEqual([null, null]);
  matters.close(part, "done");
  expect(matters.ofQuoted("v", "orders", ref("answer"))).toBe(part);
  // With one left open, a quote of what is over goes on with that one.
  expect(matters.of("v", "orders", ref("answer"))).toBe(bill);
});
