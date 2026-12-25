import { describe, expect, it } from "vitest";

import type { DepartmentPerson } from "../../shared/departments";
import { nameFromEmail, personForEmail, suggestPeople, withChange, withoutPerson, withPerson } from "./department-people";

const MEMBERS = [{ email: "Maya@Example.com", name: "Maya Chen" }, { email: "leo@example.com", name: "Leo Okafor" }];
const SAVED: DepartmentPerson[] = [
  { id: "maya@example.com", name: "Maya", email: "maya@example.com", role: "Head of Sales", lead: true },
  { id: "person:priya-agency", name: "Priya (agency)", role: "Designer" },
  { id: "sam@elsewhere.example", name: "Sam Rivera", email: "sam@elsewhere.example" },
];

describe("a department's people dialog", () => {
  it("suggests the Organization's members who are not in the department yet, by name or address", () => {
    const members = [...MEMBERS, { email: "ada@example.com", name: "Ada Obi" }];
    expect(suggestPeople(members, SAVED, "")).toEqual([]);
    expect(suggestPeople(members, SAVED, "o").map((member) => member.email)).toEqual(["leo@example.com", "ada@example.com"]);
    expect(suggestPeople(members, SAVED, "MAYA")).toEqual([]);
    expect(suggestPeople(members, SAVED, "ada@")).toEqual([{ email: "ada@example.com", name: "Ada Obi" }]);
  });

  it("adds an address as the member who has it, else as someone invited by it with a readable name", () => {
    expect(personForEmail(MEMBERS, "not-an-email")).toBeNull();
    expect(personForEmail(MEMBERS, " LEO@example.com ")).toEqual({ id: "leo@example.com", name: "Leo Okafor", email: "leo@example.com" });
    expect(personForEmail(MEMBERS, "Alex.Rivera@Example.com")).toEqual({ id: "alex.rivera@example.com", name: "Alex Rivera", email: "alex.rivera@example.com" });
    expect(nameFromEmail("alex.rivera@example.com")).toBe("Alex Rivera");
  });

  it("changes one person at a time and keeps everyone else's title and Lead as saved", () => {
    const leo = { id: "leo@example.com", name: "Leo Okafor", email: "leo@example.com" };
    expect(withPerson(SAVED, leo)).toEqual([...SAVED, leo]);
    expect(withPerson(SAVED, { ...SAVED[2]!, name: "Someone else" })).toEqual(SAVED);
    expect(withoutPerson(SAVED, "person:priya-agency").map((person) => person.name)).toEqual(["Maya", "Sam Rivera"]);
    expect(withChange(SAVED, "maya@example.com", { lead: false })[0]).toEqual({ id: "maya@example.com", name: "Maya", email: "maya@example.com", role: "Head of Sales" });
    expect(withChange(SAVED, "sam@elsewhere.example", { lead: true, role: " Closer " })).toEqual([SAVED[0], SAVED[1], { ...SAVED[2], lead: true, role: "Closer" }]);
    expect(withChange(SAVED, "person:priya-agency", { role: "" })[1]).toEqual({ id: "person:priya-agency", name: "Priya (agency)" });
  });


});

describe("who is on a department's list", () => {
});
