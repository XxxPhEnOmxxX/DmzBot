import "../server-line-packs.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openMessengers } from "../messengers/db.ts";
import { createMessengerGroupNotices, type GroupNotice } from "./messenger-group-notices.ts";

const HOUR = 60 * 60_000, DAY = 24 * HOUR;
const closes: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); });
afterEach(() => { for (const close of closes.splice(0).reverse()) close(); vi.useRealTimers(); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-group-notices-")), store = openMessengers(dir);
  closes.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const items: { to: string; about?: string; title: string; text: string }[] = [], told: Record<string, string[]> = { g: ["ana"], shared: ["ana", "bo"], none: [] };
  /** Each pending group, with its channel. */
  const waiting = new Map<string, string>(), broken = { inbox: false }, log = vi.fn();
  const inbox = {
    tellOnce: vi.fn((to: string, about: string, { title, text }: { title: string; text: string }) => {
      if (broken.inbox) throw new Error("the disk is full");
      if (!items.some((one) => one.to === to && one.about === about)) items.push({ to, about, title, text });
      return null;
    }),
    deliver: vi.fn((to: string, { title, text }: { title: string; text: string }) => { items.push({ to, title, text }); return null; }),
  };
  const open = () => {
    const notices = createMessengerGroupNotices({
      db: store.db, inbox: () => inbox as never, channelOf: (group) => (group === "gone" ? null : { id: waiting.get(group) ?? "c", name: "Front desk" }), toTell: (group) => told[group] ?? told.anyone ?? ["ana"],
      pendingIn: (channel) => [...waiting].flatMap(([group, of]) => (of === channel ? [group] : [])), nameOf: (group) => (group === "nameless" ? null : "Vendas\nof the south"), language: () => "en", log,
    });
    closes.push(() => { notices.close(); });
    return notices;
  };
  let notices = open();
  return {
    get notices() { return notices; }, db: store.db, items, waiting, told, broken, log,
    put(many: number, prefix: string, channel = "c") { for (let one = 0; one < many; one += 1) { waiting.set(`${prefix}${one}`, channel); notices.pending(`${prefix}${one}`); } },
    restart() { notices.close(); notices = open(); notices.start(); },
  };
}

describe("a group nobody decided on", () => {
  it("is told once a day for the whole channel, with how many there are", () => {
    const { items, put } = fixture();
    put(200, "g");
    expect(items).toHaveLength(1);
    vi.advanceTimersByTime(DAY - 1);
    expect(items).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(items, "those that came after the notice are in the next, though no other came").toHaveLength(2);
    expect(items[1]!.text).toContain("200");
    expect(JSON.stringify(items), "anyone can put a number in a group, and name it").not.toContain("Vendas");
    vi.advanceTimersByTime(10 * DAY);
    expect(items, "nothing new, nothing told").toHaveLength(2);
  });

  it("is told in the next notice also when the server stopped meanwhile, or was stopped when it was due", () => {
    const { items, put, restart } = fixture();
    put(2, "g"); restart();
    vi.advanceTimersByTime(HOUR);
    expect(items, "a restart is not another day").toHaveLength(1);
    vi.advanceTimersByTime(DAY - HOUR);
    expect(items).toHaveLength(2);
    put(1, "h");
    const later = fixture();
    later.put(2, "g"); later.notices.close();
    vi.advanceTimersByTime(3 * DAY);
    expect(later.items).toHaveLength(1);
    later.restart();
    expect(later.items).toHaveLength(2);
  });

  it("is not told any more once someone decided", () => {
    const { items, put, waiting } = fixture();
    put(2, "g"); waiting.clear();
    vi.advanceTimersByTime(DAY + HOUR);
    expect(items).toHaveLength(1);
    put(1, "h");
    expect(items, "and the next is told at once").toHaveLength(2);
  });

  it("does not hold back the notice of another channel", () => {
    const { items, put } = fixture();
    put(1, "g"); put(1, "h", "other");
    expect(items).toHaveLength(2);
  });

  it("is told once when the server stopped right after telling it", () => {
    const { items, put, restart, db } = fixture();
    put(1, "g");
    db.prepare("UPDATE group_notices SET at = 0, owed = 1").run();
    vi.advanceTimersByTime(HOUR);
    restart();
    expect(items).toHaveLength(1);
  });

  it("waits for someone to tell", () => {
    const { items, put, told } = fixture();
    told.anyone = [];
    put(1, "x");
    expect(items).toEqual([]);
    told.anyone = ["ana"];
    vi.advanceTimersByTime(DAY);
    expect(items).toHaveLength(1);
  });

  it("is told an hour later when it could not be, and the group is not held back by it", () => {
    const { items, put, broken, log } = fixture();
    broken.inbox = true;
    expect(() => { put(1, "g"); }).not.toThrow();
    expect(log.mock.calls.join()).not.toMatch(/disk|Front desk/);
    broken.inbox = false;
    vi.advanceTimersByTime(HOUR);
    expect(items).toHaveLength(1);
  });

  it("is told of when the clock was set back", () => {
    const { items, put } = fixture();
    put(1, "g");
    vi.setSystemTime(Date.now() - 30 * DAY);
    put(1, "h");
    expect(items).toHaveLength(2);
  });
});

describe("what happens to a group", () => {
  it("reaches whom the group says, each in one notice that names it as one line", () => {
    const { notices, items } = fixture();
    for (const what of ["out", "silenced", "endless", "lapsed"] satisfies GroupNotice[]) {
      items.length = 0;
      notices.tell("shared", what);
      expect(items.map(({ to }) => to), what).toHaveLength(2);
      expect(items[0]!.text, what).toContain('"Vendas of the south"');
      expect(items[0]!.text, what).toContain("Front desk");
    }
    expect(new Set(["out", "silenced", "endless", "lapsed"].map((what) => { items.length = 0; notices.tell("g", what as GroupNotice); return items[0]!.text; })).size).toBe(4);
  });

  it("is told to nobody when there is nobody, or no such group", () => {
    const { notices, items } = fixture();
    notices.tell("none", "out"); notices.tell("gone", "out"); notices.pending("none"); notices.pending("gone");
    expect(items).toEqual([]);
    notices.tell("nameless", "out");
    expect(items[0]!.text).toContain("no name");
  });
});
