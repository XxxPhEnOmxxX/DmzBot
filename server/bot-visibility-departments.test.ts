// Who reads a department's name (2026-12-16-12): whoever manages bots also reads an empty one, never one whose bots are
// all hidden from them.
import { describe, expect, it } from "vitest";

import { VisibleSet, type Viewer } from "./bot-visibility.ts";

const bot = { id: "b1", threadId: "t1", section: "Hidden", visibility: { people: ["person-ana"] } };
const room = { id: "g1", threadId: "t2", section: "Rooms", memberIds: ["b1"] };
// Ana's own DmzBot is hidden from everybody else, who manages bots included (ADR 0011).
const own = { id: "b2", threadId: "t3", section: "Ana's own", visibility: { people: ["person-ana"] }, defaultBot: { person: "person-ana" } };
const sections = (viewer: Viewer) => new VisibleSet([bot, own], [room], viewer, undefined, { of: () => undefined, person: viewer.kind === "member" ? viewer.person ?? null : null }).sections(["Hidden", "Rooms", "Ana's own", "Empty"]);

describe("department names", () => {
  it("adds the empty one for who manages bots, and nothing else", () => {
    expect(sections({ kind: "member", person: "person-bia" })).toEqual([]);
    expect(sections({ kind: "member", person: "person-bia", manages: true })).toContain("Empty");
    expect(sections({ kind: "member", person: "person-bia", manages: true })).not.toContain("Ana's own");
  });
});
