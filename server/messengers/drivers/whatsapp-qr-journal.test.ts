import { describe, expect, it, vi } from "vitest";

import type { DriverContext, SessionEntry } from "../driver.ts";
import { createJournal } from "./whatsapp-qr-journal.ts";

function fixture() {
  const kept = new Map<string, SessionEntry>(), box = { now: 1_000_000, fails: 0, waits: [] as number[], held: null as Promise<void> | null, shut: false };
  const session: DriverContext["session"] = {
    read: (names) => new Map(names.flatMap((name) => kept.has(name) ? [[name, kept.get(name)!.value]] : [])),
    names: (kind) => [...kept.keys()].filter((name) => name.startsWith(`${kind}/`)).reverse(),
    commit({ write = [], remove = [] }) { if (box.shut) throw new Error("This connection is closed."); for (const name of remove) kept.delete(name); for (const one of write) kept.set(one.name, one); },
  };
  const given: string[] = [], stuck = vi.fn();
  const open = () => createJournal({
    session, stuck, now: () => box.now, wait: async (ms) => { box.waits.push(ms); },
    async deliver(value) {
      const text = value.toString();
      if (text.startsWith("held") && box.held) await box.held;
      if (box.fails > 0) { box.fails -= 1; throw new Error("the core could not"); }
      given.push(text);
    },
  });
  let journal = open();
  return {
    box, kept, given, stuck, journal: () => journal, again: () => { journal = open(); },
    keep(conversation: string, text: string, hand = true) { const { write, kept: go } = journal.entry({ conversation, value: Buffer.from(text) }); session.commit({ write: [write!] }); if (hand) go(); return write!; },
    rest: () => new Promise((done) => { setTimeout(done, 5); }),
  };
}

describe("the journal of the WhatsApp connection", () => {
  it("lets go of an entry once the core has it, and the entry goes with its conversation", async () => {
    const f = fixture(), write = f.keep("ana", "one");
    expect(write.conversation).toBe("ana");
    await f.rest();
    expect(f.given).toEqual(["one"]);
    expect(f.kept.size).toBe(0);
  });

  it("gives what was left in the order it came, whatever the clock says and however it is listed", async () => {
    const f = fixture();
    for (const text of ["1", "2", "3"]) { f.keep("ana", text, false); f.box.now -= 5000; }
    f.again();
    f.keep("ana", "4", false);
    f.again();
    await f.journal().empty();
    expect(f.given).toEqual(["1", "2", "3", "4"]);
  });

  it("holds the next of the same conversation, and no other", async () => {
    const f = fixture();
    let free!: () => void;
    f.box.held = new Promise((done) => { free = done; });
    f.keep("ana", "held 1"); f.keep("ana", "2"); f.keep("bia", "3");
    await f.rest();
    expect(f.given).toEqual(["3"]);
    free();
    await f.rest();
    expect(f.given).toEqual(["3", "held 1", "2"]);
  });

  it("gives it again, waiting longer each time, when the core could not keep it", async () => {
    const f = fixture();
    f.box.fails = 4;
    f.keep("ana", "one");
    await f.rest();
    expect(f.given).toEqual(["one"]);
    expect(f.box.waits).toEqual([1000, 2000, 4000, 8000]);
    expect(f.stuck).not.toHaveBeenCalled();
  });

  it("stops at the fifth failure, and loses nothing", async () => {
    const f = fixture();
    f.box.fails = 5;
    f.keep("ana", "one"); f.keep("ana", "two");
    await f.rest();
    expect(f.stuck).toHaveBeenCalledOnce();
    expect(f.given).toEqual([]);
    f.again();
    await f.journal().empty();
    expect(f.given).toEqual(["one", "two"]);
  });

  it("closed, waits for the one being handed over and starts no other", async () => {
    const f = fixture();
    let free!: () => void, over = false;
    f.box.held = new Promise((done) => { free = done; });
    f.keep("ana", "held 1"); f.keep("ana", "2");
    await f.rest();
    const closing = f.journal().close().then(() => { over = true; });
    await f.rest();
    expect(over).toBe(false);
    free();
    await closing;
    expect(f.given).toEqual(["held 1"]);
    f.again();
    await f.journal().empty();
    expect(f.given, "what the core has is not given again").toEqual(["held 1", "2"]);
  });

  it("closed too late to write, leaves what the core has, and does not say it is stuck", async () => {
    const f = fixture();
    let free!: () => void;
    f.box.held = new Promise((done) => { free = done; });
    f.keep("ana", "held 1");
    await f.rest();
    const closing = f.journal().close();
    f.box.shut = true;
    free();
    await closing;
    expect([f.kept.size, f.stuck.mock.calls.length, f.given]).toEqual([1, 0, ["held 1"]]);
  });

  it("closes at once when what was being handed over fails, and leaves it", async () => {
    let refuse!: (error: Error) => void;
    const kept = new Map<string, Buffer>(), session = { read: () => new Map(), names: () => [], commit: ({ remove = [] }: { remove?: readonly string[] }) => { for (const name of remove) kept.delete(name); } };
    const journal = createJournal({ session, stuck: () => {}, deliver: () => new Promise((_done, fail) => { refuse = fail; }) }), { write, kept: go } = journal.entry({ conversation: "ana", value: Buffer.from("1") });
    kept.set(write!.name, write!.value);
    go();
    await new Promise((done) => { setTimeout(done, 5); });
    const closing = journal.close(), from = Date.now();
    refuse(new Error("the core could not"));
    await closing;
    expect([Date.now() - from < 500, kept.size]).toEqual([true, 1]);
  });
});
