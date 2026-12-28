import "../server-line-packs.ts";
import { describe, expect, it, vi } from "vitest";

import { createMessengerGroupNotices, type GroupNotice } from "./messenger-group-notices.ts";

const DAY = 24 * 60 * 60_000;

function fixture() {
  let at = 1_800_000_000_000 - (1_800_000_000_000 % DAY) + 1_000;
  const items: { to: string; about?: string; title: string; text: string }[] = [], told: Record<string, string[]> = { g: ["ana"], shared: ["ana", "bo"], none: [] };
  let pending = 1;
  const inbox = {
    tellOnce: vi.fn((to: string, about: string, { title, text }: { title: string; text: string }) => { if (!items.some((one) => one.to === to && one.about === about)) items.push({ to, about, title, text }); return null; }),
    deliver: vi.fn((to: string, { title, text }: { title: string; text: string }) => { items.push({ to, title, text }); return null; }),
  };
  const notices = createMessengerGroupNotices({
    inbox: () => inbox as never, channelOf: (group) => (group === "gone" ? null : { id: "c", name: "Front desk" }), toTell: (group) => told[group] ?? ["ana"],
    pendingIn: () => pending, nameOf: (group) => (group === "nameless" ? null : "Vendas\nof the south"), language: () => "en", now: () => at,
  });
  return { notices, items, next: (days = 1) => { at += days * DAY; }, count: (many: number) => { pending = many; } };
}

describe("a group nobody decided on", () => {
  it("is told once a day for the whole channel, with how many there are", () => {
    const { notices, items, next, count } = fixture();
    for (let one = 0; one < 200; one += 1) notices.pending(`g${one}`);
    expect(items).toHaveLength(1);
    next(); count(200);
    for (let one = 0; one < 200; one += 1) notices.pending(`h${one}`);
    expect(items).toHaveLength(2);
    expect(items[1]!.text).toContain("200");
    expect(JSON.stringify(items), "anyone can put a number in a group, and name it").not.toContain("Vendas");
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
