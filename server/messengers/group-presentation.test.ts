// What a bot that reads all of a group says there first, and when it starts to read (spec 2026-12-27-96, section 9).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { MessengerGroup } from "../identity/messenger-groups.ts";
import { openMessengers, type MessengerDb } from "./db.ts";
import { createGroupPresentation } from "./group-presentation.ts";
import type { OutItem, Outcome } from "./outbox.ts";

let dir: string, store: MessengerDb, group: Partial<MessengerGroup>, sees: boolean, out: OutItem[], told: [string, number][], failed: string[], hear: (outcome: Outcome) => void;
const make = () => createGroupPresentation({
  db: store.db, enqueue: (item) => {
    out.push(item);
    store.db.prepare("INSERT INTO outbox (id, conversation, purpose, message, created_at, due_at) VALUES (?, ?, ?, ?, 1, 1)").run(`o${out.length}`, item.conversation, item.purpose, item.about ?? null);
    return `o${out.length}`;
  },
  onOutcome: (listener) => { hear = listener; return () => {}; },
  groups: { group: () => group as MessengerGroup, presented: (id, at) => { told.push([id, at]); group = { ...group, readsSince: at }; } },
  readsAll: () => sees, nameOf: (bot) => ({ orders: "Orders" })[bot] ?? null, language: () => "en", failed: (id) => { failed.push(id); }, now: () => 5_000,
});
const ended = (state: "sent" | "failed", of = out.length) => {
  store.db.prepare("UPDATE outbox SET state = ? WHERE id = ?").run(state, `o${of}`);
  hear({ id: `o${of}`, conversation: "sales", purpose: "to-group", message: out[of - 1]!.about!, state });
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-intro-")); store = openMessengers(dir);
  store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES ('sales', 'office', ?, 'group', x'00', 1)").run(store.refOf("c", "sales"));
  group = { state: "active", mode: "follows", bots: ["orders"], readsSince: null }; sees = true; out = []; told = []; failed = [];
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

describe("the presentation", () => {
  it("says who it is, that it reads, for how long, and how to call it; reading starts when the service takes it", () => {
    make().present("sales");
    expect(out).toEqual([{ conversation: "sales", purpose: "to-group", bot: "orders", about: "presentation", text: expect.stringMatching(/Orders.*automatic assistant.*read.*30 days.*mention/s) }]);
    expect(told).toEqual([]);
    ended("sent");
    expect(told).toEqual([["sales", 5_000]]);
  });

  it("also says how to have it stay quiet where it speaks on its own", () => {
    make().present("sales");
    group.mode = "acts";
    store.db.exec("DELETE FROM outbox");
    make().present("sales");
    expect(out[0]!.text).not.toContain("write STOP");
    expect(out[1]!.text).toContain("write STOP");
  });

  // Security: what the service takes starts only the mode it said.
  it("starts acting only when what was taken says it acts, also where the one of following was still waiting", () => {
    const presentation = make();
    presentation.present("sales");
    group.mode = "acts";
    presentation.present("sales");
    expect(out.map(({ text }) => text!.includes("STOP"))).toEqual([false, true]);
    ended("sent", 1);
    expect(told).toEqual([]);
    ended("failed", 1);
    expect(failed, "the one that no longer holds failing is nothing to tell").toEqual([]);
    make().present("sales"); // the server came back meanwhile
    expect(out).toHaveLength(2);
    ended("sent", 2);
    expect(told).toEqual([["sales", 5_000]]);
  });

  it("does not start following by what said it acts, and is said for the mode it is in after a restart", () => {
    group.mode = "acts";
    make().present("sales");
    group.mode = "follows";
    ended("sent", 1);
    expect(told).toEqual([]);
    make().present("sales");
    expect(out[1]!.text).not.toContain("STOP");
    ended("sent", 2);
    expect(told).toEqual([["sales", 5_000]]);
  });

  it("does not start the mode when it could not be sent, which is told", () => {
    make().present("sales");
    ended("failed");
    expect([told, failed]).toEqual([[], ["sales"]]);
  });

  it("tells nobody that it did not go where it was since told to answer only who calls", () => {
    make().present("sales");
    group.mode = "called";
    ended("failed");
    expect([told, failed]).toEqual([[], []]);
  });

  it("is not said where nothing is read without a call, nor where the service does not show all", () => {
    for (const change of [{ mode: "called" as const }, { state: "stopped" as const }, { bots: [] }, { readsSince: 1 }]) {
      group = { state: "active", mode: "follows", bots: ["orders"], readsSince: null, ...change };
      make().present("sales");
    }
    group = { state: "active", mode: "follows", bots: ["orders"], readsSince: null }; sees = false;
    make().present("sales");
    expect(out).toEqual([]);
  });

  it("is said once while it waits to leave, and again after a stop between the service taking it and that being kept", () => {
    const first = make();
    first.present("sales"); first.present("sales");
    expect(out).toHaveLength(1);
    store.db.exec("UPDATE outbox SET state = 'sent'");
    make().present("sales");
    expect(out).toHaveLength(2);
  });

  it("is said again when whoever decided asks, which starts no mode over", () => {
    group.readsSince = 1;
    make().present("sales", { again: true });
    expect(out).toHaveLength(1);
    ended("sent");
    expect(told).toEqual([]);
  });
});
