// How often a bot speaks first in a group, and what stops it (spec 2026-12-27-96, section 8; G9, G11).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { MessengerGroup } from "../identity/messenger-groups.ts";
import { openMessengers, type MessengerDb } from "./db.ts";
import { createGroupPace } from "./group-pace.ts";
import type { Standing } from "./group-intake.ts";
import type { OutItem } from "./outbox.ts";

const HOUR = 3_600_000;
let dir: string, store: MessengerDb, at: number, standing: Standing | null, paused: number | null, limited: boolean, out: OutItem[], unreadable: boolean;

const enqueue = (item: OutItem): string => {
  out.push(item);
  const id = `o${out.length}`;
  store.db.prepare("INSERT INTO outbox (id, conversation, purpose, bot, message, created_at, due_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, item.conversation, item.purpose, item.bot ?? null, item.about ?? null, at, item.waitsUntil ?? at);
  return id;
};
const make = () => createGroupPace({
  db: store.db, enqueue, now: () => at, between: () => 45_000, limited: () => limited,
  groups: {
    standing: () => { if (unreadable) throw new Error("unreadable"); return standing; },
    group: () => ({ initiativePausedAt: paused }) as MessengerGroup,
  },
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-pace-")); store = openMessengers(dir);
  store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES ('sales', 'office', ?, 'group', x'00', 1)").run(store.refOf("c", "sales"));
  at = 10 * HOUR; standing = { is: "active", mode: "acts", bots: ["orders", "quotes"], readsSince: 1 }; paused = null; limited = false; out = []; unreadable = false;
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

describe("speaking first", () => {
  it("is put to leave after a short wait, as the bot, in the group", () => {
    expect(make().speak("sales", "orders", "Was the cement confirmed?")).toEqual({ ok: true, id: "o1" });
    expect(out).toEqual([{ conversation: "sales", purpose: "to-group", bot: "orders", about: "initiative", text: "Was the cement confirmed?", waitsUntil: at + 45_000 }]);
  });

  it("is four times an hour at most, the presentation counting, and a stop forgetting nothing", () => {
    enqueue({ conversation: "sales", purpose: "to-group", bot: "orders", about: "presentation", text: "hi" });
    for (let count = 0; count < 3; count++) { at += 60_000; expect(make().speak("sales", "orders", "x").ok).toBe(true); }
    expect(make().speak("sales", "orders", "x")).toEqual({ ok: false, why: "limit", afterMs: HOUR - 3 * 60_000 });
    at += HOUR - 3 * 60_000;
    expect(make().speak("sales", "orders", "x").ok).toBe(true);
  });

  it("of what the server itself decided to say, the fifth waits for its place, and counts there", () => {
    const pace = make();
    for (let count = 0; count < 4; count++) pace.speak("sales", "orders", "x");
    at += 60_000;
    expect(pace.speak("sales", "orders", "x", { wait: true }).ok).toBe(true);
    expect(out[4]!.waitsUntil).toBe(at - 60_000 + 45_000 + HOUR + 45_000);
    expect(pace.speak("sales", "orders", "x")).toMatchObject({ ok: false, why: "limit" });
  });

  it("does not count what answered a call, nor what never left", () => {
    for (let count = 0; count < 4; count++) enqueue({ conversation: "sales", purpose: "reply", bot: "orders", text: "x" });
    for (let count = 0; count < 4; count++) enqueue({ conversation: "sales", purpose: "to-group", bot: "orders", about: "initiative", text: "x" });
    store.db.exec("UPDATE outbox SET state = 'failed' WHERE purpose = 'to-group'");
    expect(make().speak("sales", "orders", "x").ok).toBe(true);
  });

  it("is only where the group is in the mode that acts, told of it, and only the bot that acts there", () => {
    for (const other of [null, { is: "stopped" as const }, { is: "active" as const, mode: "follows" as const, bots: ["orders"], readsSince: 1 }, { is: "active" as const, mode: "acts" as const, bots: ["orders"], readsSince: null }]) {
      standing = other;
      expect(make().speak("sales", "orders", "x")).toEqual({ ok: false, why: "mode", afterMs: null });
    }
    standing = { is: "active", mode: "acts", bots: ["orders", "quotes"], readsSince: 1 };
    expect(make().speak("sales", "quotes", "x")).toEqual({ ok: false, why: "mode", afterMs: null });
    expect(out).toEqual([]);
  });

  it("is not done once silence was asked, nor when the state cannot be read", () => {
    paused = 5;
    expect(make().speak("sales", "orders", "x")).toEqual({ ok: false, why: "quiet", afterMs: null });
    paused = null; unreadable = true;
    expect(make().speak("sales", "orders", "x")).toEqual({ ok: false, why: "unknown", afterMs: null });
    unreadable = false;
    expect(make().speak("sales", "orders", "  ")).toEqual({ ok: false, why: "unknown", afterMs: null });
    expect(out).toEqual([]);
  });
});

describe("what was put to leave", () => {
  const mayLeave = (written = at) => make().mayLeave("sales", written);

  it("leaves while all still allows it", () => {
    expect(mayLeave()).toBeNull();
  });

  it("is cancelled when the group left the mode, silence was asked or the state cannot be read", () => {
    paused = 5;
    expect(mayLeave()).toEqual({ why: "no-permission", at: null });
    paused = null; standing = { is: "active", mode: "follows", bots: ["orders"], readsSince: 1 };
    expect(mayLeave()).toEqual({ why: "no-permission", at: null });
    unreadable = true;
    expect(mayLeave()).toEqual({ why: "no-permission", at: null });
  });

  it("is dropped after an hour", () => {
    expect(mayLeave(at - HOUR)).toEqual({ why: "paced", at: null });
    expect(mayLeave(at - HOUR + 1)).toBeNull();
  });

  it("waits while the channel is limited", () => {
    limited = true;
    expect(mayLeave()).toEqual({ why: "paced", at: at + 60_000 });
  });
});
