import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { asksToReturn, asksToStop, createBlocks, reachOf, wishOf } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { Incoming, Sender } from "./driver.ts";
import { sealSender } from "./sender.ts";
import { createWho } from "./who.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0)) end(); });

/** Two channels of the organization on one service, one of it on another, and two of Ana's own on the first. Lia is the same
 * person to all of them; on "far" the service knows her by another id. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-blocks-")), store = openMessengers(dir);
  ends.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const channels: Record<string, { kind: string; owner: string | null; service?: string }> = {
    a: { kind: "one", owner: null }, b: { kind: "one", owner: null }, far: { kind: "one", owner: null }, other: { kind: "two", owner: null }, own: { kind: "one", owner: "p_ana" }, again: { kind: "one", owner: "p_ana" }, bo: { kind: "one", owner: "p_bo" },
  };
  const contact = (id: string, channel: string, who: string, phone?: string) => {
    store.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES (?, ?, ?, ?, 1, 1) ON CONFLICT (id) DO UPDATE SET sealed = excluded.sealed")
      .run(id, channel, store.refOf("space", who), sealSender(store, "contact", id, { id: who, name: "Lia Moreira", ...(phone ? { phone } : {}) }));
    return id;
  };
  contact("lia", "a", "lia"); contact("rui", "a", "rui"); contact("lia-b", "b", "lia");
  const rows = () => store.db.prepare("SELECT channel, why, by, at FROM blocks ORDER BY channel, why").all().map((row) => ({ ...row }));
  const stops = () => store.db.prepare("SELECT scope, at FROM stops ORDER BY scope, at").all().map((row) => ({ ...row }));
  return { dir, store, rows, stops, contact, channels, ...createBlocks(store, (channel) => reachOf(channels[channel]!, channels[channel]!.service)) };
}

describe("what asks for no more messages", () => {
  it("is one of a few phrases alone, however it is written", () => {
    for (const text of ["parar", "Parar", " PARAR. ", "“parar”", "pare!", "STOP", "Unsubscribe", "Não quero mais receber mensagens", "nao quero receber mensagens.", "pare de me mandar mensagens", "Stop messaging me"]) expect(asksToStop(text), text).toBe(true);
  });

  it("is not a sentence with the word in it, nor a word that answers other things", () => {
    for (const text of ["vou parar a máquina", "parar a máquina", "não pare", "a máquina vai parar?", "parar?", "não", "sair", "cancelar", "stop the press", "non-stop", "", "voltar"]) expect(asksToStop(text), text).toBe(false);
  });

  it("has a way back, as short", () => {
    for (const text of ["voltar", "VOLTAR.", "Start"]) expect(asksToReturn(text), text).toBe(true);
    for (const text of ["voltar amanhã", "/start", "parar", "quero voltar a máquina"]) expect(asksToReturn(text), text).toBe(false);
  });

  it("is only what they typed themselves: nothing forwarded, sent with a file or chosen on a button", () => {
    const own = { text: "parar", forwarded: false };
    expect(wishOf(own)).toBe("stop");
    expect(wishOf({ text: "voltar", forwarded: false })).toBe("return");
    expect(wishOf({ ...own, media: [] })).toBe("stop");
    for (const other of [{ forwarded: true }, { media: [{ ref: "f", kind: "image" as const }] }, { choice: "parar" }, { text: undefined }]) expect(wishOf({ ...own, ...other })).toBeNull();
  });
});

/** Two ways into one service, such as an account of its own and a company's: each knows the same person by an id of its own. */
describe("a \"stop\" where one service is reached in two ways", () => {
  const two = (owner: string | null = null) => {
    const f = fixture();
    f.channels.way = { kind: "one-way", service: "the-service", owner };
    f.channels.other2 = { kind: "another-way", service: "the-service", owner: null };
    return f;
  };

  it("holds in the other too, whichever they said it in, for who has their phone there", () => {
    const f = two();
    f.contact("here", "way", "lia", "+55 11 97770-0033");
    f.contact("there", "other2", "BR.77", "5511977700033");
    f.block("way", "here", "asked", null, 5);
    expect([f.standing("other2", "there").asked, f.stops()[0]!.scope]).toEqual([5, "org/the-service"]);
    f.unblock("way", "here", "asked");
    expect([f.standing("way", "here").asked, f.standing("other2", "there").asked]).toEqual([null, null]);
    f.block("other2", "there", "asked", null, 8);
    expect(f.standing("way", "here").asked).toBe(8);
  });

  it("taken back in the other, is still held where they said it, by the id they said it with", () => {
    const f = two();
    f.contact("here", "way", "lia", "+55 11 97770-0033");
    f.contact("there", "other2", "BR.77", "5511977700033");
    f.block("way", "here", "asked", null, 5);
    f.unblock("other2", "there", "asked");
    expect([f.standing("other2", "there").asked, f.standing("way", "here").asked], "the phone may be another person's today").toEqual([null, 5]);
  });

  it("holds only where it was said when no phone tells it is them", () => {
    const f = two();
    f.contact("here", "way", "lia", "+55 11 97770-0033");
    f.contact("there", "other2", "BR.77");
    f.block("way", "here", "asked", null, 5);
    expect([f.standing("way", "here").asked, f.standing("other2", "there").asked]).toEqual([5, null]);
  });

  it("stays apart on a channel of someone's own, and on one of a service with no other name", () => {
    const f = two("p_ana");
    f.contact("here", "way", "lia", "+55 11 97770-0033");
    f.contact("there", "other2", "BR.77", "5511977700033");
    f.contact("lia", "a", "lia", "+55 11 97770-0033");
    f.block("way", "here", "asked", null, 5);
    expect([f.standing("other2", "there").asked, f.standing("a", "lia").asked]).toEqual([null, null]);
    expect(reachOf({ kind: "one", owner: null })).toBe("org/one");
  });
});

describe("a block", () => {
  it("is of one contact on one channel when it is an admin's, and says whose it is", () => {
    const { block, standing, rows, stops } = fixture();
    block("a", "lia", "admin", "p_admin", 9);
    block("a", "lia", "asked", null, 5);
    expect([standing("a", "lia"), standing("a", "rui"), standing("b", "lia-b")]).toEqual([{ asked: 5, admin: true }, { asked: null, admin: false }, { asked: 5, admin: false }]);
    expect([rows(), stops()]).toEqual([[{ channel: "a", why: "admin", by: "p_admin", at: 9 }], [{ scope: "org/one", at: 5 }]]);
  });

  it("asked again counts from the last time, and an admin's stays as it was made", () => {
    const { block, rows, stops } = fixture();
    expect([block("a", "lia", "asked", null, 5), block("b", "lia-b", "asked", null, 8), block("a", "lia", "asked", null, 6)]).toEqual([true, false, false]);
    expect([block("a", "lia", "admin", "p_one", 5), block("a", "lia", "admin", "p_two", 8)]).toEqual([true, false]);
    expect([rows(), stops()]).toEqual([[{ channel: "a", why: "admin", by: "p_one", at: 5 }], [{ scope: "org/one", at: 8 }]]);
  });

  it("is lifted by who made it alone", () => {
    const { block, unblock, standing } = fixture();
    block("a", "lia", "asked", null, 5);
    block("a", "lia", "admin", "p_admin", 5);
    expect(unblock("a", "lia", "admin")).toBe(true);
    expect(standing("a", "lia")).toEqual({ asked: 5, admin: false });
    expect([unblock("a", "lia", "admin"), unblock("a", "lia", "asked"), standing("a", "lia")]).toEqual([false, true, { asked: null, admin: false }]);
  });

  it("is of nobody when the contact is not of that channel", () => {
    const { block, unblock, rows, stops } = fixture();
    expect([block("b", "lia", "admin", "p_admin"), block("b", "lia", "asked", null), block("a", "gone", "asked", null), unblock("b", "lia", "admin"), unblock("b", "lia", "asked")]).toEqual([false, false, false, false, false]);
    expect([rows(), stops()]).toEqual([[], []]);
  });
});

describe("an admin's block of someone the service does not always name", () => {
  const PHONE = "+5511987654321", DAY = { id: "day-1", passing: true as const, phone: PHONE }, NAMED = { id: "7001", phone: PHONE, aliases: ["day-1"] };
  function world() {
    const all = fixture(), { store } = all, who = createWho({ store, spaceOf: () => "space", personOf: () => null });
    /** They write; says whose contact it is. */
    const writes = (from: Sender) => {
      const talk = who.conversationOf("a", { is: "message", id: "m", at: 5, conversation: { id: `v/${from.id}`, kind: "direct" }, from, text: "x" } as Incoming);
      const contact = String(store.db.prepare("SELECT contact FROM conversations WHERE id = ?").get(talk)!.contact);
      all.seen("a", contact);
      return contact;
    };
    return { ...all, writes, stopped: (contact: string) => all.standing("a", contact).admin };
  }

  it("made while they went by the id of the day, holds once the service names them", () => {
    const { block, writes, stopped } = world();
    block("a", writes(DAY), "admin", "p_admin");
    expect(stopped(writes(NAMED))).toBe(true);
    expect(stopped(writes({ id: "7001", phone: "+5511900000009" })), "and by a new phone").toBe(true);
  });

  it("holds when they come back by the phone alone, on that day and on another", () => {
    const { block, writes, stopped } = world();
    block("a", writes(NAMED), "admin", "p_admin");
    expect(stopped(writes(DAY))).toBe(true);
    expect(stopped(writes({ ...DAY, id: "day-2" }))).toBe(true);
    expect(stopped(writes({ ...DAY, id: "day-3", phone: "+5511900000009" })), "another phone is somebody else").toBe(false);
  });

  it("holds by a phone learned after it was made", () => {
    const { block, writes, stopped } = world();
    block("a", writes({ id: "7001" }), "admin", "p_admin");
    writes(NAMED);
    expect(stopped(writes(DAY))).toBe(true);
  });

  it("is not of someone else the service names, who has that phone now, not even after they came by it alone", () => {
    const { block, writes, stopped } = world();
    block("a", writes(NAMED), "admin", "p_admin");
    writes({ ...DAY, id: "day-2" });
    expect(stopped(writes({ id: "8002", phone: PHONE, aliases: ["day-2"] }))).toBe(false);
  });

  it("lifted, holds by nothing they were known by, and does not come back when they join again", () => {
    const { block, unblock, writes, stopped } = world();
    block("a", writes(DAY), "admin", "p_admin");
    const named = writes(NAMED);
    expect(unblock("a", named, "admin")).toBe(true);
    expect(stopped(writes(DAY))).toBe(false);
    expect(stopped(writes(NAMED))).toBe(false);
  });

  it("says the same of who has no contact there", () => {
    const { block, about, writes, store } = world();
    block("a", writes(NAMED), "admin", "p_admin");
    const nobody = store.refOf("space", "day-9");
    expect([about("a", nobody, PHONE, true).admin, about("a", nobody, PHONE).admin]).toEqual([true, false]);
  });
});

describe("who asked for no more", () => {
  const PHONE = "+55 11 98765-4321";

  it("is not written to by any channel of the organization on that service, made later or not, and by others is", () => {
    const { block, standing, contact, channels } = fixture();
    block("a", "lia", "asked", null, 5);
    delete channels.a;
    channels.new = { kind: "one", owner: null };
    for (const channel of ["new", "other", "own", "bo"]) contact(`lia-${channel}`, channel, "lia");
    expect(["new", "other", "own", "bo"].map((channel) => standing(channel, `lia-${channel}`).asked)).toEqual([5, null, null, null]);
  });

  it("of someone's own channel, is not written to by that person's channels alone", () => {
    const { block, standing, contact } = fixture();
    for (const channel of ["own", "again", "bo"]) contact(`lia-${channel}`, channel, "lia");
    block("own", "lia-own", "asked", null, 5);
    expect([standing("own", "lia-own").asked, standing("again", "lia-again").asked, standing("bo", "lia-bo").asked, standing("a", "lia").asked]).toEqual([5, 5, null, null]);
  });

  it("is found by the phone, however it is written, when the service knows them by another id", () => {
    const { block, standing, about, contact, store } = fixture();
    contact("lia", "a", "lia", PHONE);
    block("a", "lia", "asked", null, 5);
    expect(standing("far", contact("lia-far", "far", "hidden-9", "5511987654321")).asked).toBe(5);
    expect(standing("far", contact("rui-far", "far", "hidden-8", "5511900000000")).asked).toBeNull();
    const ref = (id: string) => store.refOf("space", id);
    expect([about("b", ref("lia")).asked, about("b", ref("nobody"), PHONE).asked, about("b", ref("nobody")).asked, about("b", ref("lia"), "5511900000000").asked], "before there is a contact").toEqual([5, 5, null, 5]);
  });

  it("is found by what is learned of them later", () => {
    const { block, standing, seen, contact } = fixture();
    block("a", "lia", "asked", null, 5);
    seen("a", contact("lia", "a", "lia", PHONE));
    seen("far", contact("lia-far", "far", "hidden-9", PHONE));
    expect(standing("far", contact("lia-far", "far", "hidden-9")).asked, "the phone is no longer told").toBe(5);
    seen("a", "rui");
    expect(standing("a", "rui").asked).toBeNull();
  });

  it("comes back by themselves alone: whoever has their phone now frees the phone, and not them", () => {
    const { block, unblock, standing, contact } = fixture();
    block("a", contact("lia", "a", "lia", PHONE), "asked", null, 5);
    contact("next", "a", "someone-else", PHONE);
    expect(standing("a", "next").asked).toBe(5);
    expect(unblock("a", "next", "asked")).toBe(true);
    expect([standing("a", "next").asked, standing("a", "lia").asked]).toEqual([null, 5]);
    expect([unblock("b", "lia-b", "asked"), standing("a", "lia").asked]).toEqual([true, null]);
  });

  it("comes back on the web too, by the account they are linked by, and no other", () => {
    const { block, back, standing, contact, store } = fixture(), ref = (id: string) => store.refOf("space", id);
    block("a", contact("lia", "a", "lia", PHONE), "asked", null, 5);
    block("a", "lia", "admin", "p_admin");
    expect([back("b", ref("rui")), standing("a", "lia").asked]).toEqual([false, 5]);
    expect([back("b", ref("lia"), PHONE), standing("a", "lia")]).toEqual([true, { asked: null, admin: true }]);
  });

  it("before this version, is not written to on the channel where they asked, and by the others once they write again", () => {
    const { store, block, unblock, seen, standing } = fixture();
    const old = () => store.db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('channel/a', ?, 5)").run(store.refOf("space", "lia"));
    old();
    expect([standing("a", "lia").asked, standing("b", "lia-b").asked]).toEqual([5, null]);
    expect(block("a", "lia", "asked", null, 6), "they had asked").toBe(false);
    unblock("a", "lia", "asked");
    expect(standing("a", "lia").asked).toBeNull();
    old();
    seen("a", "lia");
    expect(standing("b", "lia-b").asked).toBe(5);
  });

  it("is a mark with no name, phone, id or conversation, which stays when the contact goes", () => {
    const { dir, block, contact, store, about } = fixture();
    block("a", contact("lia", "a", "lia-hidden-77", PHONE), "asked", null, 5);
    store.db.exec("DELETE FROM contacts");
    expect(about("a", store.refOf("space", "lia"), PHONE).asked).toBe(5);
    expect(Object.keys(store.db.prepare("SELECT * FROM stops LIMIT 1").get()!)).toEqual(["scope", "ref", "at"]);
    for (const name of readdirSync(dir)) for (const secret of [PHONE, "5511987654321", "Lia Moreira", "lia-hidden-77"]) expect(readFileSync(join(dir, name)).includes(secret), `${secret} in ${name}`).toBe(false);
  });
});

describe("a Brazilian mobile written with and without the ninth digit", () => {
  const stopped = (asked: string, then: string) => {
    const f = fixture();
    f.contact("one", "a", "one", asked); f.contact("other", "b", "other", then);
    f.block("a", "one", "asked", null, 5);
    return f.standing("b", "other").asked;
  };

  it("is the same number for who asked for no more, both ways", () => {
    expect([stopped("+55 11 98765-4321", "+55 11 8765-4321"), stopped("551187654321", "5511987654321")]).toEqual([5, 5]);
  });

  it("is not taken so of a fixed line, of another number, nor of another country", () => {
    // A fixed line begins with 2 to 5 and never had the digit.
    expect(stopped("551133334444", "5511933334444")).toBeNull();
    expect(stopped("5511987654321", "551187654320")).toBeNull();
    for (const [one, other] of [["+54 11 98765-4321", "+54 11 8765-4321"], ["+1 511 987-654-321", "+1 511 87-654-321"], ["+595 11 98765-4321", "+595 11 8765-4321"]]) expect(stopped(one!, other!), one).toBeNull();
  });
});

describe("one writing of a number finds what was kept by another", () => {
  // With and without the ninth digit of Brazil, and the 1 of Mexico.
  const PAIRS = [["5511987654321", "551187654321"], ["+55 11 8765-4321", "+55 11 98765-4321"], ["+52 1 55 1234 5678", "+52 55 1234 5678"], ["525512345678", "5215512345678"]] as const;

  it.each(PAIRS)("finds a stop kept by %s when asked by %s", (kept, asked) => {
    const f = fixture();
    f.contact("one", "a", "one", kept); f.contact("other", "b", "other", asked);
    f.block("a", "one", "asked", null, 5);
    expect(f.standing("b", "other").asked).toBe(5);
  });

  it.each(PAIRS)("finds an administrator's block kept by %s for who the service does not name, asked by %s", (kept, asked) => {
    const f = fixture();
    f.contact("one", "a", "one", kept);
    f.block("a", "one", "admin", "p_adm", 5);
    expect(f.about("a", f.store.refOf("space", "nobody"), asked, true)).toMatchObject({ admin: true, byPhone: true });
  });
});

describe("who listens for what people say about being written to", () => {
  const heard = () => {
    const f = fixture(), said: unknown[] = [];
    f.onWish((wish, channel, contact) => said.push([wish, channel, contact]));
    return { ...f, said };
  };

  it("hears each time they ask and each time they take it back, once", () => {
    const { block, unblock, said } = heard();
    block("a", "lia", "asked", null, 5); block("a", "lia", "asked", null, 6);
    unblock("a", "lia", "asked"); unblock("a", "lia", "asked");
    expect(said).toEqual([["asked", "a", "lia"], ["returned", "a", "lia"]]);
  });

  it("hears the taking back on the web, with the contact they are there, or none", () => {
    const { block, back, said, store } = heard();
    block("a", "lia", "asked", null, 5);
    expect(back("a", store.refOf("space", "lia"))).toBe(true);
    expect(back("a", store.refOf("space", "lia"))).toBe(false);
    block("a", "lia", "asked", null, 7);
    store.db.prepare("DELETE FROM contacts WHERE id = 'lia'").run();
    back("a", store.refOf("space", "lia"));
    expect(said.filter((one) => (one as string[])[0] === "returned")).toEqual([["returned", "a", "lia"], ["returned", "a", null]]);
  });

  it("hears nothing of an admin's block, and one that fails neither keeps the wish out nor the others from hearing", () => {
    const { block, unblock, onWish, standing, said } = heard();
    block("a", "lia", "admin", "p_admin"); unblock("a", "lia", "admin");
    expect(said).toEqual([]);
    const after: string[] = [];
    onWish(() => { throw new Error("no"); }); onWish((wish) => after.push(wish));
    expect(block("a", "lia", "asked", null, 5)).toBe(true);
    expect([standing("a", "lia").asked, after]).toEqual([5, ["asked"]]);
  });
});
