import { describe, expect, it } from "vitest";

import type { AgentLink } from "../../shared/agent-link.ts";
import { factsOf, linkRecord, world } from "../agent-links/fixtures.ts";
import { linkViews } from "../agent-links/view.ts";
import { personKeyOf } from "../person-key.ts";
import { readLinks } from "./links.ts";

const person = (id: string) => `person:${personKeyOf(id)}`;
const toBilling = linkRecord({ id: "l2", to: { kind: "bot", id: "billing" }, grantedBy: "gina", released: {} });

/** The lines one person gets, of these links, while these nodes are in their reading. */
function readAs(viewer: string, links: AgentLink[], nodes: string[]) {
  const facts = factsOf(world());
  const views = linkViews(links, viewer, {
    facts, policy: "owners", rounds: 4, now: 100, nameOfPerson: (id) => id, botName: (id) => id, groupName: (id) => id,
    conversation: () => ({ botId: "bruno-bot", threadId: "t-link", lastAt: 90 }), refusals: () => ({ count: 2, lastAt: 80, tool: "Bash" }),
  });
  return readLinks({ links: views, ends: (id) => links.find((link) => link.id === id) ?? null, personalOwner: facts.personalOwner }, new Set(nodes));
}

describe("the links in the reading", () => {
  it("ties the nodes they are between, a person's own agent as the person", () => {
    expect(readAs("ana", [linkRecord(), toBilling], [person("ana"), person("bruno"), "bot:billing"])).toEqual([
      { id: "link:l1", from: person("ana"), to: person("bruno"), kind: "agent", state: "active", can: [] },
      { id: "link:l2", from: person("ana"), to: "bot:billing", kind: "agent", state: "active", can: [] },
    ]);
  });

  it("marks one of the administration, and no other", () => {
    const made = linkRecord({ origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm" });
    const lines = readAs("ana", [made, toBilling], [person("ana"), person("bruno"), "bot:billing"]);
    expect(lines.map((line) => line.administration)).toEqual([true, undefined]);
  });

  it("leaves out one with an end the reader doesn't have, and one they may not see", () => {
    expect(readAs("ana", [linkRecord(), toBilling], [person("ana"), "bot:billing"]).map((link) => link.id)).toEqual(["link:l2"]);
    expect(readAs("adm", [toBilling], [person("ana")])).toEqual([]);
    expect(readAs("sam", [linkRecord()], [person("ana"), person("bruno")])).toEqual([]);
  });

  it("says how it stands and nothing of what went over it", () => {
    const [waiting] = readAs("ana", [linkRecord({ grantedBy: null, state: "pending" })], [person("ana"), person("bruno")]);
    expect(waiting!.state).toBe("pending");
    expect(JSON.stringify(readAs("bruno", [linkRecord()], [person("ana"), person("bruno")]))).not.toMatch(/t-link|Bash|bruno-bot/u);
  });
});
