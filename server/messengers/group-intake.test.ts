import { describe, expect, it } from "vitest";

import type { Incoming } from "./driver.ts";
import type { GroupMode } from "../../shared/messengers.ts";
import { keepsOf, keptOf, type Standing } from "./group-intake.ts";

type Text = Extract<Incoming, { is: "message" }>;
const SINCE = 1_000, base = { id: "m1", at: 2_000, conversation: { id: "g", kind: "group" as const, name: "Site" }, from: { id: "p", aliases: ["p2"], phone: "+5511", name: "Lia" } };
const text = (more: Partial<Text> = {}): Text => ({ is: "message", ...base, text: "hello", forwarded: false, mentioned: false, ownNumber: false, ...more });
const active = (mode: GroupMode, more: object = {}): Standing => ({ is: "active", mode, bots: ["b"], readsSince: SINCE, ...more });
const facts = { answersBot: false, blocked: false, known: false };

/** What each message is, and what is kept of it in "called" and in the two modes that read everything. */
const CASES: [string, Incoming, Partial<typeof facts>, "nothing" | "called" | "batch", "nothing" | "called" | "batch"][] = [
  ["one that calls nobody", text(), {}, "nothing", "batch"],
  ["one that mentions the bot", text({ mentioned: true }), {}, "called", "called"],
  ["an answer to the bot", text({ replyTo: "s1" }), { answersBot: true }, "called", "called"],
  ["an answer to someone else", text({ replyTo: "m0" }), {}, "nothing", "batch"],
  ["one passed on that mentions the bot", text({ mentioned: true, forwarded: true }), {}, "nothing", "batch"],
  ["one passed on as an answer to the bot", text({ replyTo: "s1", forwarded: true }), { answersBot: true }, "nothing", "batch"],
  ["an edit that now mentions the bot", { is: "edit", ...base, of: "m0", text: "@bot hello" }, {}, "nothing", "nothing"],
  ["an edit of one that is kept", { is: "edit", ...base, of: "m0", text: "hi" }, { known: true }, "called", "batch"],
  ["the taking back of one that is kept", { is: "delete", ...base, of: "m0" }, { known: true }, "called", "batch"],
  ["the taking back of one that is not", { is: "delete", ...base, of: "m0" }, {}, "nothing", "nothing"],
  ["a call from who is blocked", text({ mentioned: true }), { blocked: true }, "nothing", "nothing"],
  ["a line from who is blocked", text(), { blocked: true }, "nothing", "nothing"],
  ["a voice note", text({ text: undefined, media: [{ ref: "r", kind: "voice" }] }), {}, "nothing", "batch"],
  ["a file", text({ text: undefined, media: [{ ref: "r", kind: "document", name: "plan.pdf" }] }), {}, "nothing", "batch"],
  ["a sticker", text({ text: undefined, unsupported: "sticker" }), {}, "nothing", "nothing"],
  ["a call from before it was let read", text({ mentioned: true, at: SINCE - 1 }), {}, "nothing", "nothing"],
  ["a line from before it was let read", text({ at: SINCE - 1 }), {}, "nothing", "nothing"],
  ["one written from the channel's own account", text({ mentioned: true, ownNumber: true }), {}, "nothing", "nothing"],
  ["a reaction", { is: "reaction", ...base, of: "m0", reaction: "👍" }, { known: true }, "nothing", "nothing"],
  ["the bot being taken out", { is: "left", ...base }, {}, "nothing", "nothing"],
  ["the group under another id", { is: "moved", ...base, to: "g2" }, {}, "nothing", "nothing"],
  ["what the bot may do there", { is: "group", ...base, reads: "all", writes: true }, {}, "nothing", "nothing"],
  ["someone who came in", { is: "joined", ...base, bot: false }, {}, "nothing", "nothing"],
];

describe("what is kept of a group", () => {
  it.each(CASES)("is, of %s", (_what, message, more, called, whole) => {
    const known = { ...facts, ...more };
    expect(keepsOf(active("called"), message, known)).toBe(called);
    for (const mode of ["follows", "acts"] as const) expect(keepsOf(active(mode), message, known), mode).toBe(whole);
  });

  it("needs no word to the group where the bot reads only what calls it", () => {
    const standing = active("called", { readsSince: null });
    expect([text({ mentioned: true }), text({ replyTo: "s1" }), text()].map((message) => keepsOf(standing, message, { ...facts, answersBot: message.replyTo !== undefined }))).toEqual(["called", "called", "nothing"]);
  });

  it.each(CASES)("is nothing where nobody let the bot in, of %s", (_what, message, more) => {
    const known = { ...facts, ...more };
    for (const is of ["pending", "stopped", "refused", "out"] as const) expect(keepsOf({ is }, message, known), is).toBe("nothing");
    expect(keepsOf(null, message, known), "a standing that cannot be told").toBe("nothing");
    for (const mode of ["called", "follows", "acts"] as const) {
      expect(keepsOf(active(mode, { bots: [] }), message, known), `${mode}, with no bot`).toBe("nothing");
      if (mode !== "called") expect(keepsOf(active(mode, { readsSince: null }), message, known), `${mode}, before the group was told`).toBe("nothing");
    }
    expect(keepsOf({ is: "active", mode: "another", bots: ["b"], readsSince: SINCE } as never, message, known), "a mode nobody knows").toBe("nothing");
  });
});

describe("how it is kept", () => {
  it("has no phone and no other id of who wrote, and of the group only its id", () => {
    for (const keep of ["called", "batch"] as const) {
      expect(keptOf(text(), keep)).toMatchObject({ text: "hello", from: { id: "p", name: "Lia" } });
      expect(JSON.stringify(keptOf(text(), keep))).not.toMatch(/\+5511|"p2"|Site/);
    }
  });

  it("has what a message answers only when it called the bot, and no phone of who said it", () => {
    const message = text({ replyTo: "m0", quoted: { from: { id: "q", phone: "+5599", name: "Rui", aliases: ["q2"] }, text: "said before", media: [{ ref: "r3", kind: "image" }] } });
    expect(keptOf(message, "called")).toMatchObject({ quoted: { from: { id: "q", name: "Rui" }, text: "said before", media: [{ ref: "r3", kind: "image" }] } });
    expect(JSON.stringify(keptOf(message, "called"))).not.toMatch(/\+5599|"q2"/);
    expect(JSON.stringify(keptOf(message, "batch"))).not.toMatch(/said before|Rui|r3/);
  });

  it("holds a file nobody asked about by its kind and name alone, and a voice note whole", () => {
    const media = [{ ref: "r1", kind: "document" as const, name: "plan.pdf", mime: "application/pdf", bytes: 9 }, { ref: "r2", kind: "voice" as const, bytes: 7 }];
    expect(keptOf(text({ media }), "batch")).toMatchObject({ media: [{ ref: "", kind: "document", name: "plan.pdf" }, media[1]] });
    expect(JSON.stringify(keptOf(text({ media }), "batch"))).not.toContain("r1");
    expect(keptOf(text({ media }), "called")).toMatchObject({ media });
  });
});
