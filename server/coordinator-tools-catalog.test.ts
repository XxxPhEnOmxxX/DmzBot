// What a group's coordinator is shown (ADR 0033, 2026-12-13-11): a Chief's tools where the engine defers them, and
// without the three costliest or least needed ones where it sends them whole. A bot that coordinates nothing is unchanged.
import { afterAll, describe, expect, it } from "vitest";

import { roleToolEnv } from "./chief-level.ts";
import { availableTools, catalogProfileFromEnv } from "./drivers/agents-catalog.ts";
import { configureUnitAccess } from "./unit-access.ts";

const env = { DMZ_SKILL_AUTHORING_ENABLED: "1", DMZ_MEMORY_ENABLED: "1", DMZ_BOT_ID: "b" };
const names = (more: Record<string, string>) => availableTools(catalogProfileFromEnv({ ...env, ...more })).map((tool) => tool.name);
const TEAM = ["create_bot", "list_team_setup", "list_team_library", "propose_team_setup", "propose_bot_deletion", "manage_room", "retry_thread"];
const OMITTED = ["create_bot", "list_team_library", "manage_room"];

describe("the team tools of a group's coordinator", () => {
  const unit = { parentId: null, defaultLevel: "chat" as const, archived: false };
  configureUnitAccess({ read: () => ({ units: new Map([["u1", unit]]), people: new Map(), coordinators: new Map([["u1", "lead"]]) }), active: () => new Set() });
  afterAll(() => configureUnitAccess(null));

  it("is told apart from a Chief in the bot's settings, and no other bot gets either switch", () => {
    expect(roleToolEnv({ id: "lead", unitId: "u1" })).toMatchObject({ DMZ_CHIEF_OF_STAFF: "1", DMZ_COORDINATOR: "1" });
    expect(roleToolEnv({ id: "lead", unitId: "u1", chiefOfStaff: true })).not.toHaveProperty("DMZ_COORDINATOR");
    const plain = roleToolEnv({ id: "clerk", unitId: "u1" });
    expect(plain.DMZ_CHIEF_OF_STAFF).toBe("0");
    expect(plain).not.toHaveProperty("DMZ_COORDINATOR");
  });

  it("is a Chief's whole set where the engine defers tools", () => {
    const shown = names({ DMZ_CHIEF_OF_STAFF: "1", DMZ_COORDINATOR: "1", DMZ_AGENTS_DEFER_TOOLS: "1" });
    expect(TEAM.filter((name) => !shown.includes(name))).toEqual([]);
  });

  it("leaves three out where the engine sends every tool whole, and nothing out for a Chief", () => {
    const shown = names({ DMZ_CHIEF_OF_STAFF: "1", DMZ_COORDINATOR: "1" });
    expect(TEAM.filter((name) => !shown.includes(name)).sort()).toEqual([...OMITTED].sort());
    const chief = names({ DMZ_CHIEF_OF_STAFF: "1" });
    expect(TEAM.filter((name) => !chief.includes(name))).toEqual([]);
  });
});

// The same words reach a Chief and a coordinator, and they outlive the departments (2026-12-13-11, R8).
describe("the words of the managing tools", () => {
  it("say who may by what the reader looks after, never by a Chief or a section", () => {
    const tools = availableTools(catalogProfileFromEnv({ ...env, DMZ_CHIEF_OF_STAFF: "1" }));
    const mine = [...TEAM, "propose_profile", "propose_model", "reset_cloud_computer", "trigger", "trigger_info", "delete_trigger", "learn_skill"];
    const said = tools.filter((tool) => mine.includes(tool.name)).map((tool) => JSON.stringify(tool)).join("\n");
    expect(said.match(/Chief(s)? of Staff only|Chiefs only|in your section|your own department|to your section|A Chief of Staff/g) ?? []).toEqual([]);
  });
});
