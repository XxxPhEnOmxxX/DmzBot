// What strangers leave for the owner of a personal bot, within its limits (spec 2026-12-27-97, section 7).
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openMessengers } from "./db.ts";
import { createMessagesLeft, type LeftWords } from "./messages-left.ts";
import { stillClock } from "./testing/clock.ts";

const ends: (() => void)[] = [];
beforeEach(() => { stillClock(1_800_000_000_000); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

const DAY = 86_400_000;

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-left-")), store = openMessengers(dir), left = createMessagesLeft(store);
  ends.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const ref = (id: string) => store.refOf("one", id);
  return {
    store, left, ref,
    add: (who: string, words: LeftWords, channel = "c") => left.add(channel, ref(who), `Name ${who}`, words),
    texts: (channel = "c") => left.list(channel).map(({ text }) => text),
    raw: () => readdirSync(dir).map((name) => readFileSync(join(dir, name), "latin1")).join(""),
  };
}

describe("what a stranger leaves", () => {
  it("is kept with the name they show, and only the kind and name of a file", () => {
    const box = fixture();
    expect(box.add("eve", { text: "call me", files: [{ kind: "document", name: "a.pdf" }] })).toBe("kept");
    expect(box.left.list("c")).toEqual([{ number: expect.any(Number), ref: box.ref("eve"), name: "Name eve", at: Date.now(), text: "call me", files: [{ kind: "document", name: "a.pdf" }] }]);
    expect(box.left.list("d")).toEqual([]);
  });

  it("keeps the words of a voice note apart, sealed, and within the same room", () => {
    const box = fixture();
    box.add("eve", { text: "a".repeat(600), files: [{ kind: "voice", said: "my spoken secret ".repeat(100) }] });
    const [one] = box.left.list("c");
    expect([one!.text!.length, one!.files![0]!.said!.length]).toEqual([600, 400]);
    expect(box.raw()).not.toContain("my spoken secret");
    expect(box.add("eve", { text: "more" })).toBe("over");
  });

  it("is sealed where it is stored", () => {
    const box = fixture();
    box.add("eve", { text: "my secret words" });
    expect(box.raw()).not.toContain("my secret words");
    expect(box.raw()).not.toContain("Name eve");
  });

  it("is three messages and a thousand characters of each in a day, and the excess is not kept", () => {
    const box = fixture();
    expect(box.add("eve", { text: "x".repeat(600) })).toBe("kept");
    expect(box.add("eve", { text: "y".repeat(600) })).toBe("kept");
    expect(box.texts().map((text) => text!.length)).toEqual([600, 400]);
    expect(box.add("eve", { text: "more" }), "no character left").toBe("over");
    expect(box.add("eve", { files: [{ kind: "image", name: "i.png" }] })).toBe("kept");
    expect(box.add("eve", { files: [{ kind: "image", name: "j.png" }] }), "a fourth message").toBe("over");
    expect(box.add("mallory", { text: "hello" })).toBe("kept");
    vi.setSystemTime(Date.now() + DAY);
    expect(box.add("eve", { text: "next day" })).toBe("kept");
  });

  it("is of twenty strangers of the channel in a day", () => {
    const box = fixture();
    for (let n = 0; n < 20; n++) expect(box.add(`s${n}`, { text: "hi" })).toBe("kept");
    expect(box.add("late", { text: "too late" })).toBe("full");
    expect(box.add("s0", { text: "again" }), "who is in already").toBe("kept");
    expect(box.add("late", { text: "other channel" }, "d")).toBe("kept");
    vi.setSystemTime(Date.now() + DAY);
    expect(box.add("late", { text: "next day" })).toBe("kept");
  });

  it("is gone after thirty days with no answer", () => {
    const box = fixture();
    box.add("eve", { text: "old" });
    vi.setSystemTime(Date.now() + 30 * DAY - 1);
    expect(box.texts()).toEqual(["old"]);
    vi.setSystemTime(Date.now() + 1);
    expect(box.texts()).toEqual([]);
    expect(box.store.db.prepare("SELECT count(*) AS n FROM messages_left").get()!.n).toBe(0);
  });

  it("leaves the list of who is answered or ignored", () => {
    const box = fixture();
    box.add("eve", { text: "one" });
    box.add("mallory", { text: "two" });
    box.left.drop("c", box.ref("eve"));
    expect(box.texts()).toEqual(["two"]);
  });

  it("counts what was past the limits, without keeping it", () => {
    const box = fixture();
    for (let n = 0; n < 20; n++) box.add(`s${n}`, { text: "hi" });
    box.add("late", { text: "never stored" });
    box.add("s0", { text: "x".repeat(1_000) });
    box.add("s0", { text: "nothing left" });
    expect(box.left.excess("c")).toBe(2);
    vi.setSystemTime(Date.now() + DAY);
    expect(box.left.excess("c")).toBe(0);
  });

  it("is not kept from who the owner ignores, and the channel may take none", () => {
    const box = fixture();
    box.left.ignore("c", box.ref("eve"));
    expect([box.add("eve", { text: "hi" }), box.add("mallory", { text: "hi" })]).toEqual(["over", "kept"]);
    expect([box.left.excess("c"), box.texts()]).toEqual([0, ["hi"]]);
    expect(box.left.settings("c")).toEqual({ off: false, every: null });
    box.left.configure("c", { off: true });
    box.left.configure("c", { every: DAY });
    expect([box.left.settings("c"), box.left.settings("d")]).toEqual([{ off: true, every: DAY }, { off: false, every: null }]);
    box.left.configure("c", { off: false, every: null });
    expect(box.left.settings("c")).toEqual({ off: false, every: null });
  });

  it("drops what already waited of who is ignored", () => {
    const box = fixture();
    box.add("eve", { text: "before" });
    box.left.ignore("c", box.ref("eve"));
    expect(box.texts()).toEqual([]);
  });
});
