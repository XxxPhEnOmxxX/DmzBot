import { describe, expect, it } from "vitest";

import { TRIGGER_KINDS } from "../../shared/messenger-triggers.ts";
import { GROUP_MODES, type GroupMode } from "../../shared/messengers.ts";
import { firesOn } from "./trigger-rule.ts";

const TEXT = { is: "text" as const, forwarded: false, ownNumber: false, ownBot: false as boolean | null, linked: true };
const JOINED = { ...TEXT, is: "joined" as const, linked: false };
const GROUP = { active: true, mode: "follows" as GroupMode, follows: true };
const word = { kind: "word" as const, on: true }, newcomer = { kind: "newcomer" as const, on: true };

describe("whether a trigger fires", () => {
  it("is so for one news of each kind of trigger, and only where the group is read", () => {
    const fired: string[] = [];
    for (const kind of TRIGGER_KINDS) for (const news of [TEXT, JOINED]) for (const mode of GROUP_MODES) {
      if (firesOn({ kind, on: true }, news, { ...GROUP, mode })) fired.push(`${kind} ${news.is} ${mode}`);
    }
    expect(fired).toEqual(["word text follows", "word text acts", "newcomer joined follows", "newcomer joined acts"]);
  });

  it("is never so when it is off, the group is not active, or its bot is not the one that follows it", () => {
    for (const [trigger, news] of [[word, TEXT], [newcomer, JOINED]] as const) {
      expect(firesOn(trigger, news, GROUP)).toBe(true);
      expect(firesOn({ ...trigger, on: false }, news, GROUP), "off").toBe(false);
      expect(firesOn(trigger, news, { ...GROUP, active: false }), "stopped").toBe(false);
      expect(firesOn(trigger, news, { ...GROUP, follows: false }), "another bot").toBe(false);
      expect(firesOn(trigger, news, { ...GROUP, mode: "later-mode" as GroupMode }), "a mode nobody knows").toBe(false);
    }
  });

  it("is never so for the channel's own number or a bot of the house, nor when that cannot be told", () => {
    for (const [trigger, news] of [[word, TEXT], [newcomer, JOINED]] as const) {
      expect(firesOn(trigger, { ...news, ownNumber: true }, GROUP)).toBe(false);
      expect(firesOn(trigger, { ...news, ownBot: true }, GROUP)).toBe(false);
      expect(firesOn(trigger, { ...news, ownBot: null }, GROUP)).toBe(false);
    }
  });

  it("takes a word only from someone linked who wrote it", () => {
    expect(firesOn(word, { ...TEXT, linked: false }, GROUP)).toBe(false);
    expect(firesOn(word, { ...TEXT, forwarded: true }, GROUP)).toBe(false);
    expect(firesOn(word, { ...JOINED, linked: true }, GROUP), "who enters wrote nothing").toBe(false);
    expect(firesOn(newcomer, { ...JOINED, linked: true }, GROUP), "who enters may be anyone").toBe(true);
  });
});
