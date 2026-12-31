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
});
