// What each body may ask of a turn, on the internal routes whose permission the body decides (ADR 0012; Q188 to Q196).
import { describe, expect, it } from "vitest";

import { INTERNAL_ROUTES } from "../identity/internal-route-permissions.ts";
import { createBodyNeeds } from "./internal-body-needs.ts";

const ANA = "p_ana", DIEGO = "p_diego";
const needs = createBodyNeeds({
  triggerKind: (id) => (id.startsWith("routine") ? "schedule" : id.startsWith("app") ? "app" : "webhook"),
  settingNeeds: (body) => (body.action === "get" ? ["usage.manage"] : []),
  mcpServers: () => ({ docs: { url: "https://docs.example/mcp" }, files: { command: "files-mcp" }, broken: "not a server" }),
  conversationOwner: (threadId) => (threadId === "anas" ? ANA : null),
  section: (botId) => (botId === "nova" ? "Sales" : undefined),
  automationTurn: (turn) => turn.threadId === "run",
  ownBot: (turn) => (turn.threadId === "own" ? ANA : null),
  teamSkill: (_botId, name) => name === "shared-filing",
});
const asked = (route: string, body: unknown, turn: { threadId?: string; actor?: string } = {}) =>
  needs(`/api/internal/${route}`, body, { botId: "nova", threadId: "hall", actor: ANA, ...turn });

it("knows every route whose line leaves the rest to the body, and no other", () => {
  const decided = new Set(INTERNAL_ROUTES.filter((line) => line.body).map((line) => line.path));
  for (const { path } of INTERNAL_ROUTES) expect([path, asked(path.replace("/api/internal/", ""), {}) !== null]).toEqual([path, decided.has(path)]);
});

describe("trigger-requests", () => {
  it.each([
    [{ action: "create", kind: "schedule", routine: {} }, "routines.create"],
    [{ action: "create", kind: "webhook", webhook: {} }, "webhooks.create"],
    [{ action: "create", kind: "app", trigger: {} }, "webhooks.create"],
    [{ action: "delete", triggerId: "routine-1" }, "routines.create"],
    [{ action: "run_now", triggerId: "app-1" }, "webhooks.create"],
    [{ action: "update", triggerId: "hook-1", changes: { name: "New" } }, "webhooks.create"],
  ])("%j asks for %s", (body, permission) => {
    expect(asked("trigger-requests", { fromBotId: "nova", fromThreadId: "hall", ...body })).toEqual([permission]);
  });
});

// In an automation's run nobody is there to say yes: until the mandate decides it, wiring a way in from outside by
// tool there keeps taking bots.manage too.
it("asks a run for bots.manage as well to make or change a way in from outside, and not to set a schedule", () => {
  const run = { threadId: "run" };
  for (const body of [{ action: "create", kind: "webhook", webhook: {} }, { action: "create", kind: "app", trigger: {} }, { action: "delete", triggerId: "hook-1" }]) {
    expect(asked("trigger-requests", { fromBotId: "nova", fromThreadId: "run", ...body }, run)).toEqual(["webhooks.create", "bots.manage"]);
  }
  expect(asked("event-channel", { action: "turn_on" }, run)).toEqual(["webhooks.create", "bots.manage"]);
  expect(asked("trigger-requests", { fromBotId: "nova", fromThreadId: "run", action: "create", kind: "schedule", routine: {} }, run)).toEqual(["routines.create"]);
  expect(asked("event-channel", { action: "read" }, run)).toEqual([]);
});

it("leaves a trigger request it can't read to the route, which refuses it", () => {
  for (const body of [{}, { action: "create", kind: "made-up" }, null]) expect(asked("trigger-requests", body)).toEqual([]);
});

describe("app-settings", () => {
  it("asks for what the settings say", () => {
    expect(asked("app-settings", { action: "get", id: "x" })).toEqual(["usage.manage"]);
    expect(asked("app-settings", { action: "places" })).toEqual([]);
  });
});

it("asks for webhooks.create to change an entry channel, and for nothing more to read one", () => {
  for (const action of ["change", "turn_on", "pause", "delete"]) expect(asked("event-channel", { action })).toEqual(["webhooks.create"]);
  for (const action of ["guide", "list", "read", "test", "sample"]) expect(asked("event-channel", { action })).toEqual([]);
});

describe("mcp-servers", () => {
  it("lists for anyone who chats, and changes for who manages connectors", () => {
    expect(asked("mcp-servers", { action: "list" })).toEqual([]);
    for (const action of ["enable", "update", "sign_in", "remove", "test", "restart"]) expect([action, asked("mcp-servers", { action, name: "docs" })]).toEqual([action, ["connectors.manage"]]);
    expect(asked("mcp-servers", { action: "add", name: "new", url: "https://new.example/mcp" })).toEqual(["connectors.manage"]);
    expect(asked("mcp-servers", { action: "enable", name: "constructor" })).toEqual(["connectors.manage"]);
    for (const body of [{}, { action: "made-up" }, "list", ["list"], null]) expect([body, asked("mcp-servers", body)]).toEqual([body, ["connectors.manage"]]);
  });

  it("also asks for trust where a program would run", () => {
    const trusted = ["connectors.manage", "bots.trust"];
    for (const body of [{ action: "add", name: "new", command: "new-mcp" }, { action: "add", name: "new" }, { action: "add", name: "new", url: "https://new.example/mcp", command: "new-mcp" },
      { action: "enable", name: "files" }, { action: "update", name: "files", args: ["--all"] }, { action: "restart", name: "broken" }, { action: "update", name: "docs", command: "new-mcp" }]) {
      expect([body, asked("mcp-servers", body)]).toEqual([body, trusted]);
    }
  });
});

describe("share", () => {
  it.each([
    ["publish", ["publish.create"]], ["publish_to_repo", ["publish.create"]],
    ["import", ["bots.create"]],
    ["export", ["bots.manage"]], ["made-up", ["bots.manage"]], ["constructor", ["bots.manage"]], [undefined, ["bots.manage"]],
  ])("%s asks for %j", (action, permissions) => {
    expect(asked("share", { action })).toEqual(permissions);
  });
});

describe("skills/stage", () => {
  it("asks for the right to edit the bot only when the change is to the skills on all of the person's bots", () => {
    const own = [{ edits: "nova" }];
    for (const body of [{ action: "create", all_bots: true }, { action: "import", all_bots: true }, { action: "update", all_bots: true, skill_name: "x" },
      { action: "patch", all_bots: true, skill_name: "x" }, { action: "delete", all_bots: true, skill_name: "x" }]) {
      expect([body, asked("skills/stage", body)]).toEqual([body, own]);
    }
  });

  it("keeps every other change to a bot's skills for whoever manages bots", () => {
    for (const body of [{}, null, { action: "create" }, { action: "create", all_bots: "true" }, { action: "update", skill_name: "x" }, { action: "delete", skill_name: "x" },
      { action: "teammates", all_bots: true }, { action: "enable", all_bots: true }, { action: "rename", all_bots: true },
      { action: "create", all_bots: true, skills: [] }, { action: "update", all_bots: true, changes: [] }]) {
      expect([body, asked("skills/stage", body)]).toEqual([body, ["bots.manage"]]);
    }
  });
});

describe("the owner asking their own bot", () => {
  const own = { threadId: "own" };
  it("changes its own skills with the right to edit it", () => {
    for (const body of [{ action: "create" }, { action: "update", skill_name: "x" }, { action: "patch", skill_name: "x" }, { action: "delete", skill_name: "x" },
      { action: "import" }, { action: "batch", skills: [{ action: "create" }] }, { action: "rename", skill_name: "x", new_name: "y" }]) {
      expect([body, asked("skills/stage", body, own)]).toEqual([body, [{ edits: "nova" }]]);
    }
  });

  it("never reaches a teammate's skills or the team library's, and nothing else is opened", () => {
    for (const body of [{ action: "teammates" }, { action: "create", changes: [] }, { action: "update", skill_name: "shared-filing" }, { action: "rename", skill_name: "x", new_name: "shared-filing" },
      { action: "batch", skills: [{ action: "create" }, { action: "update", skill_name: "shared-filing" }] }, { action: "made-up" }, {}]) {
      expect([body, asked("skills/stage", body, own)]).toEqual([body, ["bots.manage"]]);
    }
  });

  it("leaves a saved Skill Burger to the route, and asks anyone else for bots.manage", () => {
    for (const route of ["skill-burgers/edit", "skill-burgers/undo"]) expect([asked(route, {}, own), asked(route, {})]).toEqual([[], ["bots.manage"]]);
  });
});

describe("a change to a bot", () => {
  it("is for who may edit that bot, the turn's own when none is named", () => {
    for (const route of ["profile-requests", "model-requests"]) {
      expect(asked(route, { forBotId: " atlas ", changes: { title: "Counts" } })).toEqual([{ edits: "atlas" }]);
      expect(asked(route, { changes: { title: "Counts" } })).toEqual([{ edits: "nova" }]);
      expect(asked(route, { forBotId: "  ", changes: {} })).toEqual([{ edits: "nova" }]);
    }
  });

  it("asks for bots.manage for a field its owner may not change, and for trust for its folder", () => {
    expect(asked("profile-requests", { changes: { browserProfile: "work" } })).toEqual([{ edits: "nova" }, { manages: "nova" }]);
    expect(asked("profile-requests", { changes: { title: "Counts", cwd: "C:/work" } })).toEqual([{ edits: "nova" }, { manages: "nova" }, "bots.trust"]);
  });
});

describe("team-setup-requests", () => {
  const create = (fields: object = {}) => ({ action: "create", key: "a", fields: { name: "Atlas", ...fields } });
  const update = (botId: string, fields: object) => ({ action: "update", botId, fields });
  const plan = (operations: unknown[], newTeams: string[] = []) => asked("team-setup-requests", { plan: { reason: "More hands", newTeams, operations } });

  it("asks for the permission of each thing it makes", () => {
    expect(plan([create()])).toEqual(["bots.create"]);
    expect(plan([create({ section: "Sales" })])).toEqual(["bots.create"]);
    expect(plan([create({ section: "Legal" })])).toEqual(["bots.create", "bots.manage"]);
    expect(plan([create({ chiefOfStaff: true })])).toEqual(["bots.create", "bots.manage"]);
    expect(plan([create({ cwd: "C:/work" })])).toEqual(["bots.create", "bots.manage", "bots.trust"]);
    expect(plan([create()], ["Legal"])).toEqual(["bots.manage", "bots.create"]);
  });

  it("asks for the right to edit each bot it changes", () => {
    expect(plan([update("atlas", { title: "Counts", soulAppend: "Be brief." }), update("orion", { modelSelection: { instanceId: "a", model: "b" } })])).toEqual([{ edits: "atlas" }, { edits: "orion" }]);
    expect(plan([update("atlas", { section: "Sales" })])).toEqual([{ edits: "atlas" }, "bots.manage"]);
    expect(plan([create(), update("atlas", { cwd: "C:/work" })])).toEqual(["bots.create", { edits: "atlas" }, { manages: "atlas" }, "bots.trust"]);
  });

  it("asks for bots.create for a plan it can't read, which the route then refuses", () => {
    for (const body of [{}, { plan: "everything" }, null]) expect(asked("team-setup-requests", body)).toEqual(["bots.create"]);
  });
});

describe("memory", () => {
  it("is the asker's to write in a conversation that is theirs alone, and for who manages bots anywhere else", () => {
    for (const route of ["memory", "memory/log"]) {
      expect(asked(route, { action: "append", text: "x" }, { threadId: "anas" })).toEqual([]);
      for (const turn of [{ threadId: "anas", actor: DIEGO }, { threadId: "anas", actor: undefined }, { threadId: "hall" }, { threadId: "hall", actor: undefined }]) {
        expect([route, turn, asked(route, { action: "append", text: "x" }, turn)]).toEqual([route, turn, ["bots.manage"]]);
      }
    }
  });

  it("takes a preference of the asker's own from any conversation, and only by that action", () => {
    expect(asked("memory", { action: "prefer", text: "Short answers." })).toEqual([]);
    expect(asked("memory/log", { action: "prefer", text: "Short answers." })).toEqual(["bots.manage"]);
    expect(asked("memory", { action: "forget", oldText: "prefer" })).toEqual(["bots.manage"]);
  });
});

it("asks to manage the bot that is edited for a field that stays within it, and the permission for one that reaches past it", () => {
  for (const changes of [{ memoryEnabled: false }, { capabilityProfile: "full" }]) {
    expect(asked("profile-requests", { forBotId: "till", changes })).toEqual([{ edits: "till" }, { manages: "till" }]);
  }
  for (const changes of [{ section: "Sales" }, { chiefOfStaff: true }, { memoryEnabled: false, visibility: [] }]) {
    expect(asked("profile-requests", { forBotId: "till", changes })).toEqual([{ edits: "till" }, "bots.manage"]);
  }
  expect(asked("bot-deletion-requests", { targetBotId: "till" })).toEqual([{ manages: "till" }]);
});
