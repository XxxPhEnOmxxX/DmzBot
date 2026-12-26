import { describe, expect, it } from "vitest";
import { departmentMentions, taggableDepartments } from "./department-mention";

const names: Record<string, string> = { u1: "Front desk", u2: "Design", u3: "AI/ML" };
const groupOf = (member: { unitId?: string }) => (member.unitId ? names[member.unitId] : undefined);
const nora = { id: "nora", name: "Nora", unitId: "u2" };
const lead = { id: "lead", name: "Design Lead", unitId: "u2" };
const solo = { id: "solo", name: "Solo" };
const ghost = { id: "ghost", name: "Ghost", unitId: "u1", hidden: true };
const members = [nora, lead, solo, ghost];

describe("group tags", () => {
  it("lists only groups with a visible bot, and a section names nothing", () => {
    expect(taggableDepartments([...members, { id: "s", name: "Sam", section: "Ops" }], groupOf)).toEqual([{ name: "Design", members: [nora, lead] }]);
  });

  it("prefers a longer bot name and rejects a longer word", () => {
    expect(departmentMentions("@Design Lead status", members, groupOf)).toEqual([]);
    expect(departmentMentions("@Designers status", members, groupOf)).toEqual([]);
    expect(departmentMentions("mail@Design /@Design", members, groupOf)).toEqual([]);
    expect(departmentMentions("【@design】 status", members, groupOf)).toEqual([nora, lead]);
  });

  it("reads a name with punctuation in it", () => {
    const scout = { id: "scout", name: "Scout", unitId: "u3" };
    expect(departmentMentions("@AI/ML status", [scout, solo], groupOf)).toEqual([scout]);
  });
});

describe("group tags (D6)", () => {
  const ana = { id: "ana", name: "Ana", unitId: "u1" };
  const bia = { id: "bia", name: "Bia", unitId: "u1" };
  const room = [ana, bia, { id: "caio", name: "Caio", unitId: "u2" }];

  it("reaches each bot of a tagged group once", () => {
    expect(departmentMentions("@front desk, then @Front desk again", room, groupOf)).toEqual([ana, bia]);
    expect(departmentMentions("@Front desk", room)).toEqual([]);
  });

  it("gives a name to the bot that has it", () => {
    const desk = { id: "desk", name: "Front desk" };
    expect(departmentMentions("@Front desk", [...room, desk], groupOf)).toEqual([]);
  });
});
