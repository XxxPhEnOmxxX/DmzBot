import { describe, expect, it } from "vitest";
import { CHAT_WIDTH, MAP_WIDTH, panesFor } from "./panes";

const NOTIFICATIONS = 56, LIST = 280, FOLDED = 72;
const beside = { map: true, chat: CHAT_WIDTH }, covered = { map: false, chat: "full" }, alone = { map: true, chat: null };
const chat = { chat: true, expanded: false, sidePanel: false };

describe("the map and the chat", () => {
  it("shows the map alone while no conversation is open, however narrow and whatever panel is open", () => {
    for (const width of [320, 700, 1400]) for (const sidePanel of [true, false]) expect(panesFor(width, { chat: false, expanded: true, sidePanel })).toEqual(alone);
  });

  it("fits both at 1440 with the list open, and not at 1024", () => {
    expect(panesFor(1440 - NOTIFICATIONS - LIST, chat)).toEqual(beside);
    expect(panesFor(1024 - NOTIFICATIONS - LIST, chat)).toEqual(covered);
    expect(panesFor(1024 - FOLDED, chat)).toEqual(beside);
  });

  it("gives the chat 440 and the map no less than 480", () => {
    expect([CHAT_WIDTH, MAP_WIDTH]).toEqual([440, 480]);
    expect(panesFor(920, chat)).toEqual(beside);
    expect(panesFor(919, chat)).toEqual(covered);
  });

  it("gives the map's place to an expanded chat and to a panel of the chat", () => {
    expect(panesFor(1400, { ...chat, expanded: true })).toEqual(covered);
    expect(panesFor(1400, { ...chat, sidePanel: true })).toEqual(covered);
  });

  it("shows the chat alone until the room is measured", () => {
    expect(panesFor(0, chat)).toEqual(covered);
  });
});
