// Keeping what a stranger leaves and telling its owner, with nothing of the stranger in what is told (spec
// 2026-12-27-97, section 7).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openMessengers } from "../messengers/db.ts";
import { stillClock } from "../messengers/testing/clock.ts";
import { createMessengerMessagesLeft } from "./messenger-messages-left.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const ends: (() => void)[] = [];
beforeEach(() => { stillClock(1_800_000_000_000); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-left-host-")), store = openMessengers(dir);
  const told: { to: string; title: string; text: string }[] = [], over: string[] = [], quiet = { until: null as number | null };
  const open = new Set<string>();
  const host = createMessengerMessagesLeft({
    store,
    channels: { channel: (id) => ({ owner: id === "shop" ? null : "p_lia" }), channels: () => [{ id: "mine", owner: "p_lia" }, { id: "shop", owner: null }] },
    inbox: () => ({
      tellOnce: (to, about, { title, text }) => { if (open.has(about)) return null; open.add(about); told.push({ to, title, text }); return null; },
      over: (about) => { if (open.delete(about)) over.push(about); },
    }),
    language: () => "en", quietUntil: () => quiet.until,
  });
  ends.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  return { host, told, over, quiet, store, leave: (who: string, text = `words of ${who}`, channel = "mine") => host.leave(channel, store.refOf("one", who), `Name ${who} +5511999990000`, { text }) };
}

describe("what a stranger leaves", () => {
  it("is kept on the channel of someone's own alone", () => {
    const box = fixture();
    expect([box.leave("eve"), box.leave("eve", "x", "shop")]).toEqual(["kept", null]);
    expect(box.host.list("mine").map(({ text }) => text)).toEqual(["words of eve"]);
    expect(box.told).toHaveLength(1);
  });

  it("is told to its owner as a count, with nothing of who left it", () => {
    const box = fixture();
    box.leave("eve", "secret words http://evil.example");
    expect(box.told).toEqual([{ to: expect.any(String), title: expect.any(String), text: "1 message from a person the bot does not know is waiting. Ask it who wrote." }]);
    expect(JSON.stringify(box.told)).not.toMatch(/eve\b|secret|evil|5511|Name/i);
  });

  it("is told once an hour, with all that waits", () => {
    const box = fixture();
    box.leave("eve");
    box.leave("mallory");
    expect(box.told).toHaveLength(1);
    vi.setSystemTime(Date.now() + HOUR - 1);
    box.host.sweep();
    expect(box.told).toHaveLength(1);
    vi.setSystemTime(Date.now() + 1);
    box.host.sweep();
    expect(box.told.map(({ text }) => text)).toEqual([expect.stringMatching(/^1 message /), "2 messages from people the bot does not know are waiting. Ask it who wrote."]);
    vi.setSystemTime(Date.now() + HOUR);
    box.host.sweep();
    expect(box.told, "nothing new").toHaveLength(2);
  });

  it("waits for the quiet hours of its owner to end", () => {
    const box = fixture();
    box.quiet.until = Date.now() + HOUR;
    box.leave("eve");
    expect(box.told).toEqual([]);
    box.quiet.until = null;
    box.host.sweep();
    expect(box.told).toHaveLength(1);
  });

  it("is told once a day when three days went by with no answer", () => {
    const box = fixture();
    box.leave("eve");
    vi.setSystemTime(Date.now() + 3 * DAY);
    box.leave("mallory");
    expect(box.told).toHaveLength(2);
    vi.setSystemTime(Date.now() + HOUR);
    box.leave("trent");
    expect(box.told).toHaveLength(2);
    vi.setSystemTime(Date.now() + DAY - HOUR);
    box.host.sweep();
    expect(box.told).toHaveLength(3);
  });

  it("looks on its own at what waited, until closed", async () => {
    const box = fixture();
    box.quiet.until = Date.now() + HOUR;
    box.leave("eve");
    box.host.start();
    box.quiet.until = null;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(box.told).toHaveLength(1);
    box.host.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("follows what its owner chose: none taken, or told as often as they said", () => {
    const box = fixture();
    box.host.configure("mine", { every: DAY });
    box.leave("eve");
    vi.setSystemTime(Date.now() + HOUR);
    box.leave("mallory");
    expect(box.told).toHaveLength(1);
    box.host.configure("mine", { off: true });
    expect(box.leave("trent"), "refused as before the channel took any").toBeNull();
  });

  it("ends the notice when none is left", () => {
    const box = fixture();
    box.leave("eve");
    vi.setSystemTime(Date.now() + 30 * DAY);
    box.host.sweep();
    expect(box.over).toEqual(["messenger-left:mine"]);
    expect(box.host.list("mine")).toEqual([]);
  });
});
