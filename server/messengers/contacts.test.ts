// What an admin does to someone who writes from outside: block them, let them again, and forget them (spec, section 11; D8).
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBlocks } from "./blocks.ts";
import { createContacts, type ContactsDeps } from "./contacts.ts";
import { openMessengers } from "./db.ts";
import { sealSender } from "./sender.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0)) end(); });

function fixture(more: Partial<ContactsDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-contacts-")), store = openMessengers(dir), blocks = createBlocks(store, () => "org/one"), calls: unknown[][] = [];
  ends.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const wrote = (channel: string, who: string) => {
    const id = `${who}-${channel}`, talk = `talk-${id}`, ref = store.refOf("one", who);
    store.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES (?, ?, ?, ?, 1, 1)").run(id, channel, ref, sealSender(store, "contact", id, { id: who, name: `Name of ${who}` }));
    store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, last_at) VALUES (?, ?, ?, 'direct', ?, ?, 1)").run(talk, channel, store.refOf(`conversation/${channel}`, who), id, store.seal("conversation", talk, "x"));
    store.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at, sealed) VALUES (?, ?, 1, 1, ?)").run(talk, store.refOf(talk, "waits"), Buffer.from("x"));
    store.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at) VALUES (?, ?, 1, 1)").run(talk, store.refOf(talk, "gone"));
    store.db.prepare("INSERT INTO outbox (id, conversation, purpose, created_at, due_at) VALUES (?, ?, 'reply', 1, 1)").run(talk, talk);
    store.db.prepare("INSERT INTO reconfirmed (channel, ref, at) VALUES (?, ?, 1)").run(channel, ref);
    return id;
  };
  const contacts = createContacts({
    store, blocks, unwanted: (...what) => { calls.push(["unwanted", ...what]); }, end: async (...what) => { calls.push(["end", ...what]); }, erase: async (...what) => { calls.push(["erase", ...what]); },
    record: (...what) => { calls.push(["record", ...what]); }, ...more,
  });
  const count = (table: string) => Number(store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);
  return { dir, store, blocks, calls, wrote, count, ...contacts };
}

describe("a contact blocked by an admin", () => {
  it("has their work ended, and it is written down once, with the channel and no more", async () => {
    const { wrote, block, calls, blocks } = fixture(), lia = wrote("a", "lia");
    await block("a", lia, "admin", "p_admin");
    expect(blocks.standing("a", lia).admin).toBe(true);
    await block("a", lia, "admin", "p_admin");
    expect(calls).toEqual([["record", "p_admin", "agents.messenger-contact-blocked", "a"], ["end", "a", lia, "p_admin"], ["end", "a", lia, "p_admin"]]);
  });

  it("is blocked first, so nothing leaves while the work ends, and stays so when it does not end", async () => {
    const box = fixture({ end: async () => { throw new Error(box.blocks.standing("a", "lia-a").admin ? "stuck" : "not blocked yet"); } });
    await expect(box.block("a", box.wrote("a", "lia"), "admin", "p_admin")).rejects.toThrow("stuck");
    expect(box.blocks.standing("a", "lia-a").admin).toBe(true);
  });

  it("is let again by an admin, and their own request stays", async () => {
    const { wrote, unblock, calls, blocks } = fixture(), lia = wrote("a", "lia");
    blocks.block("a", lia, "asked", null, 5);
    await unblock("a", lia, "admin", "p_admin");
    expect(calls, "there was nothing to lift").toEqual([]);
    blocks.block("a", lia, "admin", "p_admin");
    await unblock("a", lia, "admin", "p_admin");
    expect(blocks.standing("a", lia)).toEqual({ asked: 5, admin: false });
    expect(calls).toEqual([["record", "p_admin", "agents.messenger-contact-unblocked", "a"]]);
  });
});

describe("a contact forgotten", () => {
  it("leaves on that channel only what they asked and what an admin said; and stays on another", async () => {
    const { wrote, forgetContact, calls, blocks, store, count, dir } = fixture(), lia = wrote("a", "lia"), kept = [wrote("a", "rui"), wrote("b", "lia")], ref = store.refOf("one", "lia");
    for (const id of [lia, kept[0]!]) for (const why of ["asked", "admin"] as const) blocks.block("a", id, why, null, 5);
    await forgetContact("p_admin", lia);
    expect(store.db.prepare("SELECT id FROM contacts ORDER BY id").all().map(({ id }) => id)).toEqual([kept[1], kept[0]]);
    expect(["conversations", "inbox", "outbox", "reconfirmed", "blocks"].map(count)).toEqual([2, 4, 2, 2, 2]);
    const left = (table: string) => store.db.prepare(`SELECT * FROM ${table} WHERE ref = ?`).all(ref).map((row) => ({ ...row }));
    expect([left("blocks"), left("stops")], "with nothing that says who they are").toEqual([[{ channel: "a", ref, why: "admin", by: null, at: 5 }], [{ scope: "org/one", ref, at: 5 }]]);
    expect(calls).toEqual([
      ["erase", "a", ref, "p_admin"], ["unwanted", "talk-lia-a", [store.refOf("talk-lia-a", "waits")]], ["record", "p_admin", "agents.messenger-contact-forgotten", "a"], ["erase", "a", ref, "p_admin"],
    ]);
    store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(readFileSync(join(dir, "messengers.db")).toString("latin1")).not.toContain("talk-lia-a");
    expect(blocks.standing("a", wrote("a", "lia")), "the same person, when they write again").toEqual({ asked: 5, admin: true });
  });

  it("takes what they left for the owner with them", async () => {
    const { wrote, forgetContact, store, count } = fixture(), lia = wrote("a", "lia");
    const leave = store.db.prepare("INSERT INTO messages_left (channel, ref, sealed, at) VALUES (?, ?, x'00', 1)");
    for (const [channel, who] of [["a", "lia"], ["a", "rui"], ["b", "lia"]] as const) leave.run(channel, store.refOf("one", who));
    await forgetContact("p_admin", lia);
    expect(count("messages_left")).toBe(2);
  });

  it("asked again fails nothing and writes nothing down", async () => {
    const { wrote, forgetContact, calls } = fixture(), lia = wrote("a", "lia");
    await forgetContact("p_admin", lia);
    const before = calls.length;
    await forgetContact("p_admin", lia);
    expect(calls).toHaveLength(before);
  });

  it("is still there, to be asked again, when a conversation could not go", async () => {
    let stuck = true;
    const box = fixture({ erase: async () => { if (stuck) throw new Error("stuck"); } }), lia = box.wrote("a", "lia");
    await expect(box.forgetContact("p_admin", lia)).rejects.toThrow("stuck");
    expect([box.count("contacts"), box.calls]).toEqual([1, []]);
    stuck = false;
    await box.forgetContact("p_admin", lia);
    expect(box.count("contacts")).toBe(0);
  });

  it("is of a channel that is still there or not", async () => {
    const record = vi.fn(), box = fixture({ record }), lia = box.wrote("gone", "lia");
    await box.forgetContact("p_admin", lia);
    expect(record).toHaveBeenCalledWith("p_admin", "agents.messenger-contact-forgotten", "gone");
  });
});
