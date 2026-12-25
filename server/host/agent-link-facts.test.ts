import { describe, expect, it } from "vitest";

import { linkFacts } from "./agent-link-facts.ts";

const person = (id: string, state = "active") => ({ id, key: `p_${id.padEnd(22, "x")}`, email: `${id}@acme.test`, name: id, state: state as never });
const everyone = [person("ana"), person("bruno", "disabled"), person("gina")];
const people = { everyone: () => everyone, canManageBots: (key: string) => key === everyone[2]!.key };
const bots: Record<string, object> = {
  mine: { id: "mine", defaultBot: { person: "ana@acme.test" } },
  byKey: { id: "byKey", defaultBot: { person: everyone[2]!.key } },
  billing: { id: "billing", createdBy: "ana@acme.test" },
  stock: { id: "stock" },
  gone: { id: "gone", hidden: true },
};
const facts = linkFacts({ people, bot: (id) => bots[id] as never });

describe("what the link rules learn from the server", () => {
  it("holds a release only of the apps the person has to read, never a class or files", () => {
    const holding = linkFacts({ people, bot: (id) => bots[id] as never, appHeld: (key, app) => key === everyone[0]!.key && app === "googlecalendar" });
    expect(holding.holds("ana", {})).toBe(true);
    expect(holding.holds("ana", { sources: ["app:googlecalendar"] })).toBe(true);
    expect(holding.holds("gina", { sources: ["app:googlecalendar"] })).toBe(false);
    for (const released of [{ sources: ["app:gmail"] }, { sources: ["app:slack"] }, { classes: ["write" as const] }, { files: true as const }]) expect(holding.holds("ana", released)).toBe(false);
    expect(facts.holds("ana", { sources: ["app:googlecalendar"] })).toBe(false);
  });

  it("knows who is active and who manages bots", () => {
    expect(facts.personActive("ana")).toBe(true);
    expect(facts.personActive("bruno")).toBe(false);
    expect(facts.personActive("nobody")).toBe(false);
    expect(facts.isAdmin("gina")).toBe(true);
    expect(facts.isAdmin("ana")).toBe(false);
    expect(facts.managesExternals("gina")).toBe(true);
  });

  it("knows whose own agent a bot is, by address or by key", () => {
    expect(facts.personalOwner("mine")).toBe("ana");
    expect(facts.personalOwner("byKey")).toBe("gina");
    expect(facts.personalOwner("billing")).toBeNull();
    expect(facts.keyOfPerson("ana")).toBe(everyone[0]!.key);
  });

  it("lets a bot manager or the bot's owner manage a shared bot that is there", () => {
    expect(facts.managesBot("gina", "stock")).toBe(true);
    expect(facts.managesBot("ana", "billing")).toBe(true);
    expect(facts.managesBot("ana", "stock")).toBe(false);
    expect(facts.managesBot("gina", "mine")).toBe(false);
    expect(facts.managesBot("gina", "gone")).toBe(false);
    expect(facts.managesBot("gina", "nope")).toBe(false);
  });

  it("has no groups yet, and holds nothing released until the doors exist", () => {
    expect(facts.leadsGroup("gina", "sales")).toBe(false);
    expect(facts.groupHasCoordinator("sales")).toBe(false);
    expect(facts.holds("ana", {})).toBe(true);
    expect(facts.holds("ana", { sources: ["calendar"] })).toBe(false);
  });
});
