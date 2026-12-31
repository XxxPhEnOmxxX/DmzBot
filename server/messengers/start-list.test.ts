import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { openMessengers } from "./db.ts";
import { listStarts } from "./start-list.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });

const NOW = 1_000_000;

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-start-list-")), store = openMessengers(dir), { db } = store;
  closes.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES ('contact-1', 'c', ?, x'00', 1, 1)").run("r".repeat(43));
  db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, owner, last_at) VALUES ('conversation-1', 'c', ?, 'direct', 'contact-1', x'00', 'orders', 1)").run("r".repeat(43));
  const start = (id: string, more: { channel?: string; way?: string; by?: string; at?: number; fresh?: number; link?: string; left?: string } = {}, out?: { state: string; purpose?: string; why?: string; due?: number; bot?: string }) => {
    if (out) {
      db.prepare("INSERT INTO outbox (id, conversation, purpose, bot, state, why, created_at, due_at, settled_at) VALUES (?, 'conversation-1', ?, ?, ?, ?, 1, ?, ?)")
        .run(`out-${id}`, out.purpose ?? "to-contact", out.bot ?? "orders", out.state, out.why ?? null, out.due ?? 1, ["sent", "failed"].includes(out.state) ? 2 : null);
    }
    db.prepare("INSERT INTO starts (id, channel, link, contact, matter, way, by, out, fresh, at, left_as) VALUES (?, ?, ?, 'contact-1', NULL, ?, ?, ?, ?, ?, ?)")
      .run(id, more.channel ?? "c", more.link ?? "l", more.way ?? "order", more.by ?? "ana", out ? `out-${id}` : null, more.fresh ?? 0, more.at ?? 1, more.left ?? null);
  };
  const list = (after: string | null = null, page?: number) => listStarts(db, "c", after, { now: NOW, botOfLink: (link) => (link === "l" ? "orders" : null), ...(page === undefined ? {} : { page }) });
  return { db, start, list };
}

describe("what bots started on a channel", () => {
  it("says who asked by which way, and how each is", () => {
    const { start, list } = fixture();
    start("waits", { at: 1 }, { state: "waiting", due: NOW + 5 });
    start("leaves", { at: 2, way: "automation", by: "routine-1" }, { state: "sending", purpose: "notify-user" });
    start("went", { at: 3, way: "own", by: "demand-1", fresh: 1 }, { state: "sent", bot: "sales" });
    start("failed", { at: 4 }, { state: "failed", why: "asked" });
    expect(list()!.starts).toEqual([
      { id: "failed", at: 4, bot: "orders", way: "order", by: "ana", to: "contact", fresh: false, state: "failed", until: null, why: "asked", left: null },
      { id: "went", at: 3, bot: "sales", way: "own", by: null, to: "contact", fresh: true, state: "sent", until: null, why: null, left: null },
      { id: "leaves", at: 2, bot: "orders", way: "automation", by: null, to: "user", fresh: false, state: "waiting", until: null, why: null, left: null },
      { id: "waits", at: 1, bot: "orders", way: "order", by: "ana", to: "contact", fresh: false, state: "waiting", until: NOW + 5, why: null, left: null },
    ]);
  });

  it("says how one that went reached them, and nothing of one that has not gone or whose way is not known", () => {
    const { start, list } = fixture();
    start("free", { at: 6, left: "free" }, { state: "sent" });
    start("template", { at: 5, left: "template" }, { state: "sent" });
    start("notice", { at: 4, left: "none" }, { state: "sent" });
    start("older", { at: 3 }, { state: "sent" });
    start("waits", { at: 2, left: "template" }, { state: "waiting" });
    start("failed", { at: 1, left: "free" }, { state: "failed", why: "asked" });
    expect(list()!.starts.map(({ id, left }) => [id, left])).toEqual([["free", "free"], ["template", "template"], ["notice", null], ["older", null], ["waits", null], ["failed", null]]);
  });

  it("keeps what is left of one the outbox forgot, and the bot by its link while there is one", () => {
    const { db, start, list } = fixture();
    start("old", {}, { state: "sent" });
    start("unlinked", { link: "gone" }, { state: "sent" });
    db.prepare("DELETE FROM contacts").run();
    expect(list()!.starts).toMatchObject([{ id: "unlinked", bot: null, to: null, state: null }, { id: "old", bot: "orders", to: null, state: null, by: "ana" }]);
  });

  it("goes page by page, with neither loss nor repetition among those of one instant, and of this channel alone", () => {
    const { start, list } = fixture();
    for (const id of ["a", "b", "c", "d", "e"]) start(id, { at: 7 });
    start("elsewhere", { channel: "other" });
    const first = list(null, 2)!, second = list(first.next, 2)!, third = list(second.next, 2)!;
    expect([first, second, third].map(({ starts }) => starts.map(({ id }) => id))).toEqual([["e", "d"], ["c", "b"], ["a"]]);
    expect(third.next).toBeNull();
    expect([list("elsewhere"), list("nothing")], "a cursor that is not of this channel").toEqual([null, null]);
  });
});
