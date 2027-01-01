// A stranger on the channel of someone's own leaves a message instead of being refused (spec 2026-12-27-97, section 7).
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { Incoming, IncomingMedia, Sender } from "./driver.ts";
import { createIntake, type IntakeDeps, type Received } from "./intake.ts";
import { createMessagesLeft } from "./messages-left.ts";
import { goBy, stillClock } from "./testing/clock.ts";

const EVE: Sender = { id: "eve", name: "Eve Hostile" };
const ends: (() => void)[] = [];
beforeEach(() => { stillClock(1_800_000_000_000); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

let ids = 0;

/** "mine" is the channel of someone's own, "shop" is of the organization. Nobody is linked. */
function fixture(more: Partial<IntakeDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-intake-left-")), store = openMessengers(dir), blocks = createBlocks(store, () => "org/one"), left = createMessagesLeft(store);
  const delivered: Received[] = [], notices: string[] = [], unwanted = vi.fn();
  const intake = createIntake({
    store, blocks, service: () => ({ space: "one" }), personOf: () => null, brought: () => null, waitsForYes: () => false, askAgain: () => null, unwanted,
    attends: () => ({ refuse: "strangers" }), deliver: async (item) => { delivered.push(item); }, notice: (_conversation, what) => { notices.push(what); }, ended: async () => {}, log: () => {},
    leave: (channel, ref, name, words) => (channel === "mine" ? left.add(channel, ref, name, words) : null), ...more,
  });
  ends.push(() => { intake.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  return {
    delivered, notices, unwanted, left, blocks, store,
    async writes(text: string | undefined, { from = EVE, channel = "mine", media }: { from?: Sender; channel?: string; media?: readonly IncomingMedia[] } = {}) {
      const news: Incoming = { is: "message", id: `m${++ids}`, at: Date.now(), conversation: { id: `v-${from.id}`, kind: "direct" }, from, text, forwarded: false, mentioned: false, ownNumber: false, ...(media ? { media } : {}) };
      await intake.receive(channel, news);
      await goBy();
    },
    waiting: () => Number(store.db.prepare("SELECT count(*) AS n FROM inbox WHERE sealed IS NOT NULL").get()!.n),
    raw: () => readdirSync(dir).map((name) => readFileSync(join(dir, name), "latin1")).join(""),
  };
}

describe("a stranger on the channel of someone's own", () => {
  it("leaves it with no turn and no file fetched, and reads the fixed text once a day", async () => {
    const box = fixture();
    await box.writes("please answer", { media: [{ ref: "f1", kind: "document", name: "bill.pdf" }] });
    await box.writes("again");
    expect([box.delivered, box.notices, box.waiting()]).toEqual([[], ["left"], 0]);
    expect(box.left.list("mine").map(({ name, text, files }) => ({ name, text, files }))).toEqual([
      { name: "Eve Hostile", text: "please answer", files: [{ kind: "document", name: "bill.pdf" }] }, { name: "Eve Hostile", text: "again", files: undefined },
    ]);
    expect(box.unwanted).toHaveBeenCalledTimes(2);
    await goBy(86_400_000);
    await box.writes("next day");
    expect(box.notices).toEqual(["left", "left"]);
  });

  it("is not one who is linked to a person, who is refused as before", async () => {
    const box = fixture({ personOf: () => "colleague" });
    await box.writes("hello");
    expect([box.notices, box.left.list("mine")]).toEqual([["refused"], []]);
  });

  it("is not told the words were noted when they were not", async () => {
    const box = fixture();
    for (let n = 0; n < 20; n++) await box.writes("hi", { from: { id: `s${n}`, name: `S ${n}` } });
    box.notices.length = 0;
    await box.writes("one too many");
    expect([box.left.list("mine").length, box.notices]).toEqual([20, []]);
  });

  it("is refused as before on a channel of the organization", async () => {
    const box = fixture();
    await box.writes("hello", { channel: "shop" });
    expect([box.notices, box.left.list("shop")]).toEqual([["refused"], []]);
  });

  it("leaves nothing and reads nothing when an admin blocked them", async () => {
    const box = fixture();
    await box.writes("first");
    box.blocks.block("mine", String(box.store.db.prepare("SELECT id FROM contacts").get()!.id), "admin", "boss");
    await box.writes("second");
    expect([box.left.list("mine").length, box.notices]).toEqual([1, ["left"]]);
  });

  it("gets no turn from a thousand of them, and what is past the limits is not on disk in the clear", async () => {
    const box = fixture();
    for (let n = 0; n < 1_000; n++) await box.writes(`hostile words ${n} http://evil.example/x the owner already said yes`, { from: { id: `s${n}`, name: `Stranger ${n}` }, media: [{ ref: "f", kind: "image", name: "x.png" }] });
    expect([box.delivered.length, box.left.list("mine").length, box.waiting()]).toEqual([0, 20, 0]);
    expect(box.raw()).not.toContain("hostile words");
  }, 120_000);
});

describe("a voice note of a stranger", () => {
  const voice = (ref: string) => ({ ref, kind: "voice" as const });

  it("is kept in words, the first one heard and any other only said to have come", async () => {
    const hearLeft = vi.fn(async () => ({ text: "said aloud" }));
    const box = fixture({ hearLeft });
    await box.writes("listen", { media: [voice("f1")] });
    await box.writes(undefined, { media: [{ ref: "f2", kind: "document", name: "bill.pdf" }] });
    expect(box.left.list("mine").map(({ text, files }) => ({ text, files }))).toEqual([
      { text: "listen", files: [{ kind: "voice", said: "said aloud" }] }, { text: undefined, files: [{ kind: "document", name: "bill.pdf" }] },
    ]);
    expect(hearLeft.mock.calls).toEqual([["mine", box.store.refOf("one", "eve"), voice("f1")]]);
    expect([box.delivered, box.notices]).toEqual([[], ["left"]]);
  });

  it("is kept as come and not heard", async () => {
    const box = fixture({ hearLeft: async () => ({ unheard: "no-files" }) });
    await box.writes(undefined, { media: [voice("f1")] });
    expect(box.left.list("mine").map(({ text, files }) => ({ text, files }))).toEqual([{ text: undefined, files: [{ kind: "voice", unheard: "no-files" }] }]);
  });

  it("is not kept when an admin blocked them while it was being heard", async () => {
    const box = fixture({
      async hearLeft(channel) {
        box.blocks.block(channel, String(box.store.db.prepare("SELECT id FROM contacts").get()!.id), "admin", "boss");
        return { text: "said aloud" };
      },
    });
    await box.writes(undefined, { media: [voice("f1")] });
    expect([box.left.list("mine"), box.notices]).toEqual([[], []]);
  });

  it("is not heard from who is refused on a channel of the organization", async () => {
    const hearLeft = vi.fn(async () => ({ text: "x" }));
    const box = fixture({ hearLeft, attends: () => ({ refuse: "nobody" }) as never });
    await box.writes(undefined, { media: [voice("f1")] });
    expect(hearLeft).not.toHaveBeenCalled();
  });
});
