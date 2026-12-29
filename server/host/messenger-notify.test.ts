import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import type { StartRequest } from "../messengers/starts.ts";
import { createMessengerNotify, toldPlacesOf, type NotifyDeps } from "./messenger-notify.ts";

const NOW = Date.now(), ANA = { key: "p_ana", id: "ana" }, OWN = { way: "own" as const, demand: "d1" };

function fixture(more: Partial<NotifyDeps> = {}) {
  const asked: StartRequest[] = [];
  const now = { prefers: "telegram" as string | undefined, quiet: null as number | null, why: {} as Record<string, "asked" | "no-permission" | "never-wrote"> };
  const notify = createMessengerNotify({
    preferred: () => now.prefers, quietUntil: () => now.quiet,
    placesOf: (_person, kind) => (kind === "telegram" ? ["t1"] : kind === "whatsapp" ? ["w1"] : []),
    start(request) { asked.push(request); const why = now.why[request.conversation]; return why ? { ok: false, why } : { ok: true, id: `o${asked.length}` }; },
    ...more,
  });
  const tell = (text = "The report is ready.") => notify({ bot: "orders", person: ANA, origin: OWN, text, from: { thread: "t", message: "m" } });
  return { asked, now, tell };
}

describe("telling a user by the channel they prefer", () => {
  it("goes by it, as something the bot starts, for them alone", () => {
    const f = fixture();
    expect(f.tell()).toEqual({ is: "going" });
    expect(f.asked).toEqual([{ conversation: "t1", purpose: "notify-user", bot: "orders", person: "ana", origin: OWN, text: "The report is ready.", from: { thread: "t", message: "m" } }]);
  });

  it.each([[undefined], ["web"]])("stays on the web, and says nothing of it, to who prefers %s", (prefers) => {
    const f = fixture();
    f.now.prefers = prefers;
    expect([f.tell(), f.asked]).toEqual([{ is: "web" }, []]);
  });

  it("stays on the web, with why, when that channel does not take it, and tries no other", () => {
    const f = fixture();
    f.now.why = { t1: "asked" };
    expect(f.tell()).toEqual({ is: "kept", channel: "telegram", why: "asked" });
    f.now.prefers = "signal";
    expect(f.tell()).toEqual({ is: "kept", channel: "signal", why: "not-linked" });
    expect(f.asked.map(({ conversation }) => conversation)).toEqual(["t1"]);
  });

  it("goes by another conversation of the same channel when the first does not take it", () => {
    const f = fixture({ placesOf: () => ["t1", "t2"] });
    f.now.why = { t1: "never-wrote" };
    expect(f.tell()).toEqual({ is: "going" });
    f.now.why = { t1: "never-wrote", t2: "no-permission" };
    expect(f.tell(), "the first is where they talk with the bot").toEqual({ is: "kept", channel: "telegram", why: "never-wrote" });
  });

  it("waits for the end of their quiet hours", () => {
    const f = fixture();
    f.now.quiet = NOW + 3_600_000;
    expect(f.tell()).toEqual({ is: "going" });
    expect(f.asked[0]).toMatchObject({ notBefore: NOW + 3_600_000 });
  });

  it("starts nothing for a turn nobody can place", () => {
    const f = fixture();
    expect(createMessengerNotify({ preferred: () => "telegram", quietUntil: () => null, placesOf: () => ["t1"], start: () => { throw new Error("asked"); } })({ bot: "orders", person: ANA, origin: null, text: "x", from: { thread: "t", message: "m" } }))
      .toEqual({ is: "kept", channel: "telegram", why: "no-permission" });
    expect(f.asked).toEqual([]);
  });
});

describe("where someone may be told", () => {
  it("is where they were spoken with, on a channel of that kind that is on for them and this bot, the bot's own first", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE contacts (id TEXT, ref TEXT); CREATE TABLE conversations (id TEXT, channel TEXT, kind TEXT, contact TEXT, owner TEXT, last_at INTEGER);
      INSERT INTO contacts VALUES ('k1', 'r-ana'), ('k2', 'r-ana'), ('k3', 'r-bia');
      INSERT INTO conversations VALUES ('late', 'c1', 'direct', 'k1', NULL, 9), ('own', 'c2', 'direct', 'k2', 'orders', 5), ('group', 'c1', 'group', 'k1', NULL, 9), ('bias', 'c1', 'direct', 'k3', NULL, 9),
        ('elsewhere', 'c3', 'direct', 'k1', NULL, 9), ('shut', 'c4', 'direct', 'k1', NULL, 9)`);
    const spaces: Record<string, string> = { c1: "s", c2: "s", c3: "other", c4: "s", c5: "s" };
    const places = toldPlacesOf(db, {
      channels: () => ["c1", "c2", "c3", "c4"].map((id) => ({ id, kind: "telegram", on: true })), serves: (channel) => channel !== "c4", spaceOf: (channel) => spaces[channel]!,
      refsOf: (person) => (person === "ana" ? [{ space: "s", ref: "r-ana" }] : []),
    });
    expect(places({ id: "ana" }, "telegram", "orders")).toEqual(["own", "late"]);
    expect([places({ id: "ana" }, "whatsapp", "orders"), places({ id: "rui" }, "telegram", "orders")]).toEqual([[], []]);
    db.close();
  });
});
