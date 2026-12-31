import { describe, expect, it } from "vitest";

import type { TeamSetupRequest } from "../../shared/team-setup.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import { createTeamSetupReach } from "./team-setup-reach.ts";

const clerk = { id: "clerk", mcpServers: [] } as unknown as BotRecord;
const request = (mcpServers: string[] | undefined) => ({ botId: "lead", threadId: "t",
  operations: [{ action: "update", botId: "clerk", fields: { mcpServers } }] }) as unknown as TeamSetupRequest;
const reach = (requester: string | null) => createTeamSetupReach({
  people: { permissionsOf: (person) => new Set(person === "keeper" ? ["connectors.manage", "bots.manage"] : ["bots.manage"]) },
  profileOff: () => [], bot: () => clerk, requester: () => requester,
});

describe("what a team setup may open", () => {
  it("opens nothing on a turn with no person, and still lets it narrow", () => {
    expect(reach(null).asked(request(["erp"]))).toBe("mcpServers");
    expect(reach(null).asked(request(undefined))).toBe("mcpServers");
    expect(reach(null).asked(request([]))).toBeNull();
  });

  it("goes by who asked", () => {
    expect(reach("keeper").asked(request(["erp"]))).toBeNull();
    expect(reach("other").asked(request(["erp"]))).toBe("mcpServers");
  });

  it("goes by who answers, and an answer with no session opens nothing", () => {
    expect(reach("keeper").answered({ kind: "turn" } as RequestAuth, request(["erp"]))).toBe("mcpServers");
  });
});

describe("whether the answer to the bot may name what was left out", () => {
  const conversation = (readers: string[]) => createTeamSetupReach({
    people: { permissionsOf: () => new Set() }, profileOff: () => [], bot: () => clerk, requester: () => "ana",
    conversation: { people: () => readers, reads: () => true, botsOf: () => ["lead"], operators: () => [], seesBot: () => true, edits: (person) => person === "ana" },
  });

  it("does only where everyone who reads the conversation may read the bot's list", () => {
    expect(conversation(["ana"]).told("t", ["clerk"])).toBe(true);
    expect(conversation(["ana", "bia"]).told("t", ["clerk"])).toBe(false);
  });

  it("does not where who reads cannot be told", () => {
    expect(conversation([]).told("t", ["clerk"])).toBe(false);
    expect(reach("keeper").told("t", ["clerk"])).toBe(false);
  });
});
