import { describe, expect, it } from "vitest";
import { unitMentions, taggableUnits } from "./unit-mention";

const names: Record<string, string> = { u1: "Front desk", u2: "Design", u3: "AI/ML" };
const groupOf = (member: { unitId?: string }) => (member.unitId ? names[member.unitId] : undefined);
const nora = { id: "nora", name: "Nora", unitId: "u2" };
const lead = { id: "lead", name: "Design Lead", unitId: "u2" };
const solo = { id: "solo", name: "Solo" };
const ghost = { id: "ghost", name: "Ghost", unitId: "u1", hidden: true };
const members = [nora, lead, solo, ghost];

describe("group tags", () => {
  it("lists only groups with a visible bot, and a section names nothing", () => {
    expect(taggableUnits([...members, { id: "s", name: "Sam", section: "Ops" }], groupOf)).toEqual([{ name: "Design", members: [nora, lead] }]);
  });

  it("prefers a longer bot name and rejects a longer word", () => {
    expect(unitMentions("@Design Lead status", members, groupOf)).toEqual([]);
    expect(unitMentions("@Designers status", members, groupOf)).toEqual([]);
    expect(unitMentions("mail@Design /@Design", members, groupOf)).toEqual([]);
    expect(unitMentions("【@design】 status", members, groupOf)).toEqual([nora, lead]);
  });

  it("reads a name with punctuation in it", () => {
    const scout = { id: "scout", name: "Scout", unitId: "u3" };
    expect(unitMentions("@AI/ML status", [scout, solo], groupOf)).toEqual([scout]);
  });
});

describe("group tags (D6)", () => {
  const ana = { id: "ana", name: "Ana", unitId: "u1" };
  const bia = { id: "bia", name: "Bia", unitId: "u1" };
  const room = [ana, bia, { id: "caio", name: "Caio", unitId: "u2" }];

  it("reaches each bot of a tagged group once", () => {
    expect(unitMentions("@front desk, then @Front desk again", room, groupOf)).toEqual([ana, bia]);
    expect(unitMentions("@Front desk", room)).toEqual([]);
  });

  it("gives a name to the bot that has it", () => {
    const desk = { id: "desk", name: "Front desk" };
    expect(unitMentions("@Front desk", [...room, desk], groupOf)).toEqual([]);
  });
});
