// What an agent is told and may send says nothing of departments (2026-12-13-11, R8-F): bots are told apart by group.
import { describe, expect, it } from "vitest";

import { availableTools, catalogProfileFromEnv } from "./drivers/agents-catalog.ts";
import { PEER_ACCESS_HELP, peerRosterSystemPrompt, reachablePeers, type RosterMember } from "./peer-roster.ts";
import { readTeamSetupPlan } from "./team-setup-requests.ts";

const bot = (id: string, extra: Partial<RosterMember> = {}): RosterMember => ({ id, name: id, ...extra } as RosterMember);

describe("the agent contract and departments", () => {
  it("describes no team tool by department, and offers no field that names one", () => {
    const tools = availableTools(catalogProfileFromEnv({ DMZ_CHIEF_OF_STAFF: "1" }));
    const shown = tools.filter((tool) => ["list_bots", "list_rooms", "manage_room", "propose_team_setup", "list_team_setup", "find_teammates", "coordinate_bots"].includes(tool.name));
    expect(shown.map((tool) => tool.name)).toContain("propose_team_setup");
    expect(JSON.stringify(shown)).not.toMatch(/department|newTeams|"section"/i);
  });

  it("takes neither a department nor a new one in a setup plan", () => {
    const plan = (fields: object, extra: object = {}) => readTeamSetupPlan({ reason: "r", ...extra, operations: [{ action: "update", botId: "b", fields }] });
    expect(plan({ title: "Desk" })).not.toBeNull();
    expect(plan({ section: "Ops" })).toBeNull();
    expect(plan({ title: "Desk" }, { newTeams: ["Ops"] })).toBeNull();
  });

  it("lists teammates without saying where they are filed", () => {
    const me = bot("me", { section: "Work" }), other = bot("other", { section: "Design" });
    const prompt = peerRosterSystemPrompt([other], me);
    expect(prompt).not.toMatch(/department|\(Design\)/i);
    expect(PEER_ACCESS_HELP).not.toMatch(/department/i);
  });

  it("keeps the reader's own group at the head of a capped roster", () => {
    const me = bot("me", { unitId: "u1" });
    const team = [bot("far", { unitId: "u2" }), bot("loose"), bot("near", { unitId: "u1" })];
    expect(reachablePeers(team, me).map((one) => one.id)).toEqual(["near", "far", "loose"]);
  });
});
