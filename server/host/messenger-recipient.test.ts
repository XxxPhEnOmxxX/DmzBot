import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createBlocks } from "../messengers/blocks.ts";
import { openMessengers } from "../messengers/db.ts";
import { openSender } from "../messengers/sender.ts";
import { createStartLimits } from "../messengers/starts.ts";
import { createWho } from "../messengers/who.ts";
import { createRecipients, readRecipient } from "./messenger-recipient.ts";

const PHONE = "+5527999990000", RUI = { id: "id-rui", conversation: "talk-rui" };
let dir: string, store: ReturnType<typeof openMessengers>, asked: string[], users: Record<string, string>, held: string[], found: typeof RUI | null | Error;

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-recipient-")); store = openMessengers(dir); asked = []; users = {}; held = []; found = RUI; });
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

const rows = (table: "contacts" | "conversations" | "starts") => store.db.prepare(`SELECT * FROM ${table}`).all();
const who = () => createWho({ store, spaceOf: () => "one", personOf: () => null });
const blocks = () => createBlocks(store, () => "org/one");
/** Rui wrote, by himself. */
const wrote = (at = 1) => who().conversationOf("c", { is: "delete", of: "x", id: "n", at, conversation: { id: RUI.conversation, kind: "direct" }, from: { id: RUI.id, name: "Rui Lima", phone: PHONE } });
const recipients = () => createRecipients({
  store, blocks: blocks(), who: who(), limits: createStartLimits({ store, restored: () => false }), spaceOf: () => "one",
  personOf: (_channel, _space, ref) => Object.entries(users).find(([id]) => store.refOf("one", id) === ref)?.[1] ?? null,
  findIn: () => async (phone) => { asked.push(phone); if (found instanceof Error) throw found; return found; },
  taken: (_channel, _bot, contact) => held.includes(contact),
});
const reach = (over: object = {}) => recipients().reach({ channel: "c", link: "l1", perDay: 20, bot: "orders", by: "p_ana", phone: PHONE, name: "Rui", ...over });

describe("who a person says to write to", () => {
  it.each([
    ["+55 (27) 99999-0000", { phone: PHONE }], ["Rui +55 27 99999-0000", { phone: PHONE, name: "Rui" }], ["+5527999990000, Rui da Silva", { phone: PHONE, name: "Rui da Silva" }], ["Rui Lima", { name: "Rui Lima" }],
  ])("reads %s", (to, read) => { expect(readRecipient(to)).toEqual(read); });

  it.each(["", "27 99999-0000", "+55 27 99999-0000 and +55 27 98888-0000", "+5527999990000; +5527988880000", "+12", "Rui\nLia"])("takes no list and no phone without its country: %j", (to) => { expect(readRecipient(to)).toBeNull(); });
});

describe("someone known by name", () => {
  it("is only who talks with this bot, and nothing is asked of the service", () => {
    const talk = wrote(5);
    expect(recipients().named("c", "orders", "Rui Lima")).toEqual([]);
    store.db.prepare("UPDATE conversations SET owner = 'orders'").run();
    expect(recipients().named("c", "orders", "rui lima")).toEqual([{ conversation: talk, name: "Rui Lima", since: 5 }]);
    expect(recipients().named("c", "another", "Rui Lima")).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("is also who left a message there and talks with no bot yet", () => {
    const talk = wrote(5);
    const leave = (at: number) => store.db.prepare("INSERT INTO messages_left (channel, ref, sealed, at) VALUES ('c', ?, x'00', ?)").run(store.refOf("one", RUI.id), at);
    expect(recipients().named("c", "orders", "Rui Lima")).toEqual([]);
    leave(Date.now() - 31 * 86_400_000);
    expect(recipients().named("c", "orders", "Rui Lima"), "past its time").toEqual([]);
    leave(Date.now());
    expect(recipients().named("c", "orders", "Rui Lima")).toEqual([{ conversation: talk, name: "Rui Lima", since: 5 }]);
    expect(recipients().named("another", "orders", "Rui Lima")).toEqual([]);
    // One another bot has stays that bot's.
    store.db.prepare("UPDATE conversations SET owner = 'another'").run();
    expect(recipients().named("c", "orders", "Rui Lima")).toEqual([]);
  });
});

describe("two who left a message under one name", () => {
  it("are both found, for the bot to say there is more than one and choose neither", () => {
    for (const id of ["a", "b"]) {
      who().conversationOf("c", { is: "delete", of: "x", id, at: 5, conversation: { id: `talk-${id}`, kind: "direct" }, from: { id, name: "Rui Lima" } });
      store.db.prepare("INSERT INTO messages_left (channel, ref, sealed, at) VALUES ('c', ?, x'00', ?)").run(store.refOf("one", id), Date.now());
    }
    // A third of that name who left nothing is not found by what the others left.
    who().conversationOf("c", { is: "delete", of: "x", id: "c", at: 5, conversation: { id: "talk-c", kind: "direct" }, from: { id: "c", name: "Rui Lima" } });
    expect(recipients().named("c", "orders", "Rui Lima")).toHaveLength(2);
  });
});

describe("someone by their phone, after the yes", () => {
  it("is born a contact who never wrote, under the name the person said", async () => {
    const done = await reach();
    expect(done).toMatchObject({ is: "contact", fresh: true });
    expect(asked).toEqual([PHONE]);
    const [contact] = rows("contacts"), [talk] = rows("conversations");
    expect(contact).toMatchObject({ channel: "c", last_at: null });
    expect(talk).toMatchObject({ contact: contact!.id, last_at: null, owner: null });
    expect(openSender(store, "contact", String(contact!.id), contact!.sealed as Uint8Array)).toEqual({ id: RUI.id, phone: PHONE, name: "Rui", said: "order" });
  });

  it("is the one contact when two ask at the same time, and the name the service gave stays", async () => {
    const [one, other] = await Promise.all([reach(), reach({ name: "Ruizinho" })]);
    expect(one).toMatchObject({ is: "contact" });
    expect(other).toEqual({ ...one });
    expect(rows("contacts")).toHaveLength(1);
    wrote(9);
    expect(await reach({ name: "Ruizinho" })).toMatchObject({ is: "contact", fresh: false });
    const [contact] = rows("contacts");
    expect(openSender(store, "contact", String(contact!.id), contact!.sealed as Uint8Array)).toEqual({ id: RUI.id, phone: PHONE, name: "Rui Lima" });
  });

  it("spends the day's limit on the question itself, also when nobody has it", async () => {
    found = null;
    expect(await reach({ perDay: 1 })).toEqual({ is: "no", why: "not-found" });
    expect(await reach({ perDay: 1 })).toMatchObject({ is: "no", why: "day-limit" });
    expect(asked).toHaveLength(1);
    expect(rows("contacts")).toEqual([]);
  });

  it("does not spend it twice on who is found: the start itself counts", async () => {
    await reach();
    expect(rows("starts")).toEqual([]);
  });

  it("says it could not ask, and keeps nobody", async () => {
    found = new Error("down");
    expect(await reach()).toEqual({ is: "no", why: "unreachable" });
    expect(rows("contacts")).toEqual([]);
  });

  it("is not who asked for no more, by the phone or by the id, and keeps nobody", async () => {
    blocks().block("c", String(store.db.prepare("SELECT contact FROM conversations WHERE id = ?").get(wrote())!.contact), "asked", null);
    store.db.exec("DELETE FROM contacts");
    expect(await reach()).toEqual({ is: "no", why: "asked" });
    found = { id: "id-new", conversation: "talk-new" };
    expect(await reach()).toEqual({ is: "no", why: "asked" });
    expect(rows("contacts")).toEqual([]);
  });

  it("is told as a user when they are one", async () => {
    users[RUI.id] = "u-rui";
    expect(await reach()).toMatchObject({ is: "user", person: "u-rui" });
  });

  it("is not who talks with another bot, nor who an operator answers", async () => {
    const talk = wrote(), contact = String(rows("contacts")[0]!.id);
    store.db.prepare("UPDATE conversations SET owner = 'sales'").run();
    expect(await reach()).toEqual({ is: "no", why: "not-owner" });
    store.db.prepare("UPDATE conversations SET owner = 'orders'").run();
    expect(await reach()).toEqual({ is: "contact", conversation: talk, contact, fresh: false });
    held = [contact];
    expect(await reach()).toEqual({ is: "no", why: "taken" });
  });
});

// The service writes to a phone and tells nobody who has one (spec 2026-12-27-98, section 7).
describe("someone by their phone, where the service does not tell who has one", () => {
  const byPhone = () => createRecipients({
    store, blocks: blocks(), who: who(), limits: createStartLimits({ store, restored: () => false }), spaceOf: () => "one",
    personOf: (_channel, _space, ref) => Object.entries(users).find(([id]) => store.refOf("one", id) === ref)?.[1] ?? null,
    findIn: () => null, registersByPhone: () => true, taken: (_channel, _bot, contact) => held.includes(contact),
  });
  const to = (over: object = {}) => byPhone().reach({ channel: "c", link: "l1", perDay: 20, bot: "orders", by: "p_ana", phone: PHONE, name: "Rui", ...over });
  const register = () => who().register("c", { id: PHONE, conversation: PHONE }, PHONE, "Rui", "adm");

  // Security: a phone said in a conversation is written to only where someone who administers the channel put it there.
  it("is nobody unless they wrote or were registered, and no row and no start come of it", async () => {
    expect(await to()).toEqual({ is: "no", why: "not-found" });
    expect([rows("contacts"), rows("conversations"), rows("starts")]).toEqual([[], [], []]);
  });

  it("is who was registered, who never wrote", async () => {
    const { contact } = register();
    expect(await to()).toEqual({ is: "contact", contact, conversation: String(rows("conversations")[0]!.id), fresh: true });
    expect(rows("starts")).toEqual([]);
  });

  it("is who already wrote with that phone", async () => {
    const conversation = wrote();
    expect(await to()).toMatchObject({ is: "contact", conversation, fresh: false });
  });

  it("is not written to when the phone or their id asked for no more, and another bot's conversation stays its own", async () => {
    register();
    store.db.prepare("UPDATE conversations SET owner = 'another'").run();
    expect(await to()).toEqual({ is: "no", why: "not-owner" });
    store.db.prepare("UPDATE conversations SET owner = NULL").run();
    blocks().block("c", String(rows("contacts")[0]!.id), "asked", null);
    expect(await to()).toEqual({ is: "no", why: "asked" });
  });

  /** Rui wrote with his phone as the service gives it, which may not be how it was typed. */
  const writes = (phone: string, id = "id-rui") => String(store.db.prepare("SELECT contact FROM conversations WHERE id = ?").get(
    who().conversationOf("c", { is: "delete", of: "x", id: "n", at: 1, conversation: { id: `talk-${id}`, kind: "direct" }, from: { id, phone } }))!.contact);
  const forget = () => store.db.exec("DELETE FROM conversations; DELETE FROM contacts");

  // Security: an admin's block is of the number, and forgetting whoever it was does not open the way to it again.
  it.each([["as it was", PHONE], ["without the 9", "+552799990000"]])("is not written to when an administrator blocked whoever had the phone, forgotten and registered again (%s)", async (_form, wroteAs) => {
    blocks().block("c", writes(wroteAs), "admin", "adm");
    forget();
    const { contact } = register();
    expect(blocks().standing("c", contact)).toMatchObject({ admin: true, byPhone: true });
    expect(await to()).toEqual({ is: "no", why: "asked" });
  });

  it.each([
    ["registered with the 9, writes without it", PHONE, "+552799990000"], ["registered without the 9, writes with it", "+552799990000", PHONE],
    ["Mexico's with the 1, writes without it", "+5215512345678", "+525512345678"], ["Mexico's without the 1, writes with it", "+525512345678", "+5215512345678"],
  ])("is not written to when who asked for no more is the same number: %s", async (_case, registered, wroteAs) => {
    who().register("c", { id: registered, conversation: registered }, registered, "Rui", "adm");
    blocks().block("c", writes(wroteAs), "asked", null);
    expect(await to({ phone: registered })).toEqual({ is: "no", why: "asked" });
  });

  // Security: a Brazilian landline and the mobile that differs from it by the 9 alone are two numbers.
  it.each([["asked"], ["admin"]] as const)("is another than the mobile that has the same digits with a 9, for an order and for who %s", async (why) => {
    const mobile = "+5511934567890", landline = "+551134567890";
    const theirs = writes(mobile);
    expect(await to({ phone: landline })).toEqual({ is: "no", why: "not-found" });
    who().register("c", { id: landline, conversation: landline }, landline, "Loja", "adm");
    blocks().block("c", theirs, why, why === "admin" ? "adm" : null);
    const done = await to({ phone: landline });
    expect(done).toMatchObject({ is: "contact", fresh: true });
    expect((done as { contact: string }).contact).not.toBe(theirs);
    expect(blocks().standing("c", (done as { contact: string }).contact)).toEqual({ asked: null, admin: false });
  });

  it("leaves a number of another country as it was typed", async () => {
    who().register("c", { id: "+1551934567890", conversation: "x" }, "+1551934567890", "Ann", "adm");
    expect(await to({ phone: "+155134567890" })).toEqual({ is: "no", why: "not-found" });
  });

  it("is reached through their own conversation when they use the bot", async () => {
    wrote();
    users = { [RUI.id]: "p_rui" };
    expect(await to()).toEqual({ is: "user", person: "p_rui" });
  });
});
