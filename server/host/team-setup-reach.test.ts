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

describe("the line a team setup leaves in the History", () => {
  const kept: unknown[] = [];
  const recording = (requester: string | null) => createTeamSetupReach({
    people: { permissionsOf: () => new Set() }, profileOff: () => [], bot: () => clerk, requester: () => requester,
    history: { changes: { recordChange: (change) => { kept.push(change); return "c1"; } }, version: () => 7, personId: (key) => `id-${key}` },
  });
  const lists = [{ botId: "clerk", before: [], after: ["erp"] }, { botId: "other", before: null, after: null }];

  it("is of who asked, by the lead, one for each bot whose list changed", () => {
    kept.length = 0;
    recording("ana").recorded(request(["erp"]), undefined, lists);
    expect(kept).toEqual([{
      by: "id-ana", via: "bot", botId: "lead", orgVersion: 7,
      operations: [{ op: "set_bot_server_list", bot: "clerk", servers: ["erp"] }],
      undo: [{ op: "set_bot_server_list", bot: "clerk", to: [], now: ["erp"] }],
      touched: [{ key: "bot:clerk.servers", after: { list: ["erp"] } }],
    }]);
  });

  it("is not written with no person", () => {
    kept.length = 0;
    recording(null).recorded(request(["erp"]), undefined, lists);
    recording("ana").recorded(request(["erp"]), { kind: "turn" } as RequestAuth, lists);
    expect(kept).toEqual([]);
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
