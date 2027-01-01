// What a turn may call on the internal routes in server mode, with the real table and the real crossing of permissions.
import { describe, expect, it } from "vitest";

import { AGENTS_TOOL_ALIASES } from "../../shared/agents-tool-names.ts";
import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId } from "../../shared/capabilities.ts";
import type { ConnectionId } from "../../shared/connections.ts";
import { PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { INTERNAL_ROUTES, internalUseOf } from "../identity/internal-route-permissions.ts";
import { readBy } from "../connections.ts";
import { capabilitiesOff } from "../tool-groups.ts";
import type { BotLimits } from "./bot-limits.ts";
import { createInternalTurnGate } from "./internal-turn-gate.ts";
import { enterRequest, narrowedHere, narrowRequest } from "../request-context.ts";
import { createLateToolResults } from "./late-tool-results.ts";
import { NOT_IN_GROUP } from "./messenger-group-reach.ts";
import { turnRecordOf } from "./session-bearer.ts";

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa", DIEGO = "p_dddddddddddddddddddddd", GONE = "p_gggggggggggggggggggggg";

const BODY_DEPS = { triggerKind: () => "webhook" as const, settingNeeds: () => [], mcpServers: () => undefined, conversationOwner: () => null, ownBot: () => null, teamSkill: () => false };

/** A bot with nothing turned off. */
const NO_LIMITS = () => ({ off: [], scope: undefined, computer: true });

/** A server whose people hold these permissions, with one bot of Diego's and one nobody owns. */
function gate(held: Record<string, readonly Permission[]>) {
  return createInternalTurnGate({
    people: { permissionsOf: (key) => (held[key] ? new Set(held[key]) : null) },
    bot: (id) => (id === "diegos" ? { reportsTo: DIEGO } : id === "anas" ? { createdBy: ANA } : id === "nobodys" ? {} : undefined),
    body: BODY_DEPS, limits: NO_LIMITS,
  });
}
const unread = async (): Promise<unknown> => { throw new Error("the body was read"); };
const ask = (turns: ReturnType<typeof gate>, route: string, capability: { botId: string; flowStep?: true; threadId?: string; actor?: string }, body?: unknown) => {
  const [method, path] = route.split(" ");
  return turns.refusal({ threadId: "t", ...capability }, method!, `/api/internal/${path}`, body === undefined ? unread : async () => body);
};

describe("a leader's conversation about what its group was asked", () => {
  const turns = createInternalTurnGate({
    people: { permissionsOf: () => new Set(PERMISSIONS) }, bot: () => ({ createdBy: ANA }), body: BODY_DEPS, limits: NO_LIMITS, givesOut: (threadId) => threadId === "lead",
  });
  const inLead = (route: string, body?: unknown) => ask(turns, route, { botId: "anas", threadId: "lead", actor: ANA }, body);

  it("lets nothing write but who does it, whatever the turn may elsewhere", async () => {
    const open: string[] = [];
    for (const { methods, path, turn } of INTERNAL_ROUTES) for (const method of methods) {
      if (turn === "off" || method === "GET" || path === "/api/internal/demands") continue;
      const answer = await inLead(`${method} ${path.replace("/api/internal/", "").replace(/:\w+/g, "x")}`, {});
      if ((answer as { code?: string } | null)?.code !== "gives_out") open.push(path.replace("/api/internal/", ""));
    }
    expect(open.sort(), "only what carries the engine's own calls").toEqual(["hook", "mcp-http/:kind", "tool-result", "tool-timing"]);
  });

  it("lets demands say who does it and read, and write no words", async () => {
    for (const action of ["list", "read", "assign", "take"]) expect([action, await inLead("POST demands", { action })]).toEqual([action, null]);
    for (const action of ["open", "update", "close", "same", "link", "undo", undefined]) expect([action, await inLead("POST demands", { action })]).toMatchObject([action, { code: "gives_out" }]);
    expect(await ask(turns, "POST demands", { botId: "anas", threadId: "other", actor: ANA }), "its other conversations are as they were").toBeNull();
  });
});

describe("a turn in a messenger's group", () => {
  const refusals: string[] = [];
  const turns = createInternalTurnGate({
    people: { permissionsOf: () => new Set(PERMISSIONS) }, bot: () => ({ createdBy: ANA }), limits: NO_LIMITS, body: { ...BODY_DEPS, contact: (threadId) => threadId === "group" || threadId === "unread" }, onRefused: (_turn, permission) => { refusals.push(permission); },
    inGroup: (threadId) => { if (threadId === "unread") throw new Error("unread"); return threadId === "group"; },
    apart: (threadId) => threadId === "matter",
  });
  const every = INTERNAL_ROUTES.filter(({ turn }) => turn !== "off").flatMap(({ methods, path }) => methods.map((method) => `${method} ${path.replace("/api/internal/", "").replace(/:\w+/g, "x")}`));
  const openTo = async (threadId: string, actor?: string) => {
    const open: string[] = [];
    for (const route of every) {
      const answer = await ask(turns, route, { botId: "anas", threadId, ...(actor ? { actor } : {}) }, {});
      if (JSON.stringify(answer) !== JSON.stringify({ error: NOT_IN_GROUP, code: "not_in_group" })) open.push(route);
    }
    return open.sort();
  };
  const CARRIED = ["GET skill-read", "GET skills", "GET tool-result", "POST group-connections", "POST hook", "POST mcp-http/x", "POST memory", "POST tool-result", "POST tool-timing"];

  it("reaches what carries it, the bot's skills and the notes of its line, by any method, whoever asked and whatever they may elsewhere", async () => {
    expect(await openTo("group", ANA)).toEqual(CARRIED);
    expect(await openTo("group")).toEqual(CARRIED);
    expect(refusals, "nobody is told a permission is missing").toEqual([]);
  });

  it("is what a conversation is when that cannot be read", async () => {
    expect(await openTo("unread", ANA)).toEqual(CARRIED);
  });

  it("is refused before its body is read, and no other conversation is", async () => {
    expect(await ask(turns, "POST vm-exec", { botId: "anas", threadId: "group", actor: ANA })).toEqual({ error: NOT_IN_GROUP, code: "not_in_group" });
    for (const route of ["POST memory", "GET skills", "POST mcp-call", "POST group-connections"]) expect(await ask(turns, route, { botId: "anas", threadId: "matter", actor: ANA }), route).toEqual({ error: NOT_IN_GROUP, code: "not_in_group" });
    expect(await ask(turns, "POST messenger", { botId: "anas", threadId: "matter", actor: ANA }, { action: "off_matter" })).not.toEqual({ error: NOT_IN_GROUP, code: "not_in_group" });
    for (const action of ["transfer", "stop_messages", "speak", "left_read", undefined]) expect(await ask(turns, "POST messenger", { botId: "anas", threadId: "matter", actor: ANA }, { action }), String(action)).toEqual({ error: NOT_IN_GROUP, code: "not_in_group" });
    expect((await openTo("other", ANA)).length).toBe(every.length);
  });

  it("uses the connections marked for it only where the bot's own selection has the tool for them", async () => {
    const use = (limits: BotLimits | null) => ask(createInternalTurnGate({
      people: { permissionsOf: () => new Set(PERMISSIONS) }, bot: () => ({ createdBy: ANA }), body: BODY_DEPS, inGroup: () => true, limits: () => limits,
    }), "POST group-connections", { botId: "anas", threadId: "group", actor: ANA }, { action: "list" });
    expect(await use({ off: [], scope: undefined, computer: true }), "a bot with every tool").toBeNull();
    expect(await use({ off: [], scope: { allow: ["mcp:agents:group_connections"] }, computer: true })).toBeNull();
    const without = { code: "bot_limit", errorParams: { tool: "group_connections" } };
    expect(await use({ off: [], scope: { allow: ["mcp:agents:list_bots"] }, computer: true }), "left out of what it has").toMatchObject(without);
    expect(await use({ off: [], scope: { deny: ["mcp:agents:group_connections"] }, computer: true }), "taken from it").toMatchObject(without);
    expect(await use(null), "a selection that cannot be read").toMatchObject(without);
  });
});

describe("a turn's call to an internal route", () => {
  it("is refused with the permission it lacks, in the words and the key the app shows", async () => {
    expect(await ask(gate({ [ANA]: ["rooms.create"], [DIEGO]: PERMISSIONS }), "POST pages/publish", { botId: "diegos", actor: ANA })).toEqual({
      error: "This action needs the permission publish.create",
      errorKey: "serverError.agents.permission",
      errorParams: { permission: "publish.create" },
      code: "agent_permission",
      permission: "publish.create",
    });
  });

  it("passes when whoever asked and the bot's owner both hold the permission, and not when either lacks it", async () => {
    const both = gate({ [ANA]: ["publish.create"], [DIEGO]: ["publish.create"] });
    expect(await ask(both, "POST pages/publish", { botId: "diegos", actor: ANA })).toBeNull();
    expect(await ask(gate({ [ANA]: ["publish.create"], [DIEGO]: [] }), "POST pages/publish", { botId: "diegos", actor: ANA })).toMatchObject({ code: "agent_permission", permission: "publish.create" });
    expect(await ask(gate({ [ANA]: [], [DIEGO]: ["publish.create"] }), "POST pages/publish", { botId: "diegos", actor: ANA })).toMatchObject({ code: "agent_permission", permission: "publish.create" });
  });

  it("is refused everything but chat when nobody asked for the turn, or whoever did is gone", async () => {
    const turns = gate({ [DIEGO]: PERMISSIONS });
    for (const capability of [{ botId: "diegos" }, { botId: "diegos", actor: GONE }]) {
      expect(await ask(turns, "POST pages/publish", capability)).toMatchObject({ code: "agent_permission" });
      expect(await ask(turns, "GET agents", capability)).toBeNull();
    }
  });

  it("gives a bot nobody owns the permissions of use, never one of the administrative ones", async () => {
    const turns = gate({ [ANA]: PERMISSIONS });
    expect(await ask(turns, "POST create-room", { botId: "nobodys", actor: ANA })).toBeNull();
    expect(await ask(turns, "POST vm-exec", { botId: "nobodys", actor: ANA })).toMatchObject({ permission: "bots.trust" });
  });

  it("reads the body only where it decides, and asks for what it needs", async () => {
    const from = { fromBotId: "diegos", fromThreadId: "t" };
    const route = "POST trigger-requests", webhook = { ...from, action: "create", kind: "webhook", webhook: {} }, schedule = { ...from, action: "create", kind: "schedule", routine: {} };
    const member = gate({ [ANA]: ["routines.create"], [DIEGO]: PERMISSIONS }), capability = { botId: "diegos", actor: ANA };
    expect(await ask(member, route, capability, schedule)).toBeNull();
    expect(await ask(member, route, capability, webhook)).toMatchObject({ code: "agent_permission", permission: "webhooks.create" });
    expect(await ask(gate({ [ANA]: PERMISSIONS, [DIEGO]: ["routines.create"] }), route, capability, webhook)).toMatchObject({ permission: "webhooks.create" });
    // Neither permission: refused by the line, with the body unread.
    expect(await ask(gate({ [ANA]: [], [DIEGO]: PERMISSIONS }), route, capability)).toMatchObject({ code: "agent_permission" });
    await expect(ask(member, route, capability)).rejects.toThrow("the body was read");
    expect(await ask(member, "POST share", capability, { action: "import" })).toMatchObject({ permission: "bots.create" });
  });

  it("asks who may edit the bot the body names", async () => {
    const turns = gate({ [ANA]: [], [DIEGO]: ["bots.manage"] }), edit = (botId: string, forBotId?: string) => ask(turns, "POST model-requests", { botId, actor: ANA }, { forBotId });
    expect(await edit("anas")).toBeNull();
    expect(await edit("diegos", "anas")).toBeNull();
    for (const [from, to] of [["diegos", undefined], ["anas", "diegos"], ["nobodys", "anas"], ["anas", "gone"]] as const) {
      expect([from, to, await edit(from, to)]).toEqual([from, to, expect.objectContaining({ code: "agent_permission", permission: "bots.manage" })]);
    }
  });

  it("says whether a turn holds a permission, for a route that leaves out what it may not read", () => {
    const turns = gate({ [ANA]: ["providers.manage"], [DIEGO]: PERMISSIONS });
    expect(turns.holds({ botId: "diegos", threadId: "t", actor: ANA })("providers.manage")).toBe(true);
    expect(turns.holds({ botId: "diegos", threadId: "t", actor: ANA })("server.manage")).toBe(false);
    expect(turns.holds({ botId: "diegos", threadId: "t" })("providers.manage")).toBe(false);
  });

  it("is refused where the table has no line, or the route is off", async () => {
    const turns = gate({ [ANA]: PERMISSIONS, [DIEGO]: PERMISSIONS });
    for (const route of ["POST made-up", "DELETE threads", "POST phone/claim"]) expect([route, await ask(turns, route, { botId: "diegos", actor: ANA })]).toEqual([route, expect.objectContaining({ code: "route_undeclared" })]);
  });
});

describe("the bearer of the engine's hooks",  () => {
  const turns = gate({ [ANA]: PERMISSIONS, [DIEGO]: PERMISSIONS });
  const asking = INTERNAL_ROUTES.filter((line) => line.turn !== "chat" && line.turn !== "off").flatMap((line) => line.methods.map((method) => `${method} ${line.path.replace("/api/internal/", "")}`));

  it("grants none of a person's permissions while its turn runs, though the turn's other bearers do", async () => {
    const live = { botId: "diegos", threadId: "t", kind: "hooks", actor: ANA }, agents = { ...live, kind: "agents" };
    // skills/stage (2026-12-17-27) and the two Skill Burger edits (2026-12-17-32) left this list: their body decides.
    expect(asking.length).toBeGreaterThan(15);
    for (const route of asking) {
      expect([route, await ask(turns, route, turnRecordOf(agents), {})]).toEqual([route, null]);
      expect([route, await ask(turns, route, turnRecordOf(live))]).toEqual([route, expect.objectContaining({ code: "agent_permission" })]);
    }
    expect(await ask(turns, "POST hook", turnRecordOf(live))).toBeNull();
    expect(turnRecordOf(agents)).toEqual(agents);
  });

  it("grants none either in the minute after its turn ended", async () => {
    const late = createLateToolResults();
    late.turnEnded({ threadId: "t", botId: "diegos", turnId: "1", token: "synthetic-hooks", toolUseIds: new Set(["call"]) });
    const ended = late.endedTurnCapability("Bearer synthetic-hooks")!;
    for (const route of asking) expect([route, await ask(turns, route, ended)]).toEqual([route, expect.objectContaining({ code: "agent_permission" })]);
    expect(await ask(turns, "POST hook", ended)).toBeNull();
  });
});


describe("what a refused call leaves behind", () => {
  it("reports the permission, why and the route, and nothing for a call that passes", async () => {
    const refused: unknown[] = [];
    const turns = createInternalTurnGate({ limits: NO_LIMITS,
      people: { permissionsOf: (key) => (key === ANA ? new Set(["rooms.create"]) : key === DIEGO ? new Set(PERMISSIONS) : null) },
      bot: () => ({ reportsTo: DIEGO }), body: BODY_DEPS,
      onRefused: (capability, permission, reason, route) => { refused.push({ actor: capability.actor, permission, reason, route }); },
    });
    await ask(turns, "POST pages/publish", { botId: "diegos", actor: ANA });
    await ask(turns, "POST pages/publish", { botId: "diegos", actor: DIEGO });
    await ask(turns, "POST pages/publish", { botId: "diegos" });
    expect(refused).toEqual([
      { actor: ANA, permission: "publish.create", reason: "actor-lacks", route: "POST /api/internal/pages/publish" },
      { actor: undefined, permission: "publish.create", reason: "no-actor", route: "POST /api/internal/pages/publish" },
    ]);
  });
});

describe("a turn asked for through a messenger", () => {
  it("is told to send the person to the web for what they hold only there, and plainly refused the rest", async () => {
    const turns = createInternalTurnGate({ limits: NO_LIMITS,
      people: { permissionsOf: (key) => new Set<Permission>(key === ANA && !narrowedHere(ANA) ? ["bots.manage"] : key === DIEGO ? PERMISSIONS : []) },
      bot: () => ({ reportsTo: DIEGO }), body: { ...BODY_DEPS, contact: (threadId) => threadId === "talk" }, web: () => "https://dmz.example.test",
    });
    await Promise.resolve().then(async () => {
      enterRequest("POST", "/api/internal/x");
      narrowRequest(ANA, () => {});
      expect(await ask(turns, "POST team-memory", { botId: "b", actor: ANA })).toMatchObject({
        code: "agent_permission", permission: "bots.manage", errorKey: "serverError.agents.permissionOnWeb", errorParams: { permission: "bots.manage", link: "https://dmz.example.test" },
      });
      expect(await ask(turns, "POST team-memory", { botId: "b", threadId: "talk", actor: ANA }), "whoever is outside has no web").toMatchObject({ errorKey: "serverError.agents.permission" });
      for (const [route, actor] of [["POST pages/publish", ANA], ["POST team-memory", GONE]] as const) {
        expect(await ask(turns, route, { botId: "b", actor })).toMatchObject({ errorKey: "serverError.agents.permission" });
      }
    });
  });
});

describe("what was turned off or left out for the bot", () => {
  const all: Record<string, readonly Permission[]> = { [ANA]: PERMISSIONS };
  /** A server where Ana may do everything, and her bot has these limits. */
  const limited = (limits: { off?: readonly CapabilityId[]; scope?: unknown } | null) => createInternalTurnGate({
    people: { permissionsOf: (key) => (all[key] ? new Set(all[key]) : null) },
    bot: () => ({ createdBy: ANA }), body: BODY_DEPS, limits: () => limits && { off: limits.off ?? [], scope: limits.scope, computer: true },
  });
  const say = (turns: ReturnType<typeof limited>, route: string, body: unknown = {}) => ask(turns, route, { botId: "anas", actor: ANA }, body);
  /** Each declared route as a call, with a value for each part of its path. */
  const calls = INTERNAL_ROUTES.flatMap((line) => line.turn === "off" ? [] : line.methods.map((method) => ({ line, route: `${method} ${line.path.replace("/api/internal/", "").replace(/:\w+/g, "x")}`, use: internalUseOf(method, line)! })));

  it("is refused by every route its tools call, each by its own capability, and by no other", async () => {
    for (const { route, use } of calls) {
      for (const id of CAPABILITY_IDS) {
        const answer = await say(limited({ off: [id] }), route);
        const needs = "tools" in use ? use.tools.every((name) => CAPABILITIES[id].tools.some((tool) => (AGENTS_TOOL_ALIASES[name]?.tools ?? [name]).includes(tool)))
          : "server" in use && (CAPABILITIES[id].servers as readonly string[] | undefined)?.includes(use.server) === true;
        // A body names one of the tools of these: which, the next test says.
        if ("tools" in use && use.named) continue;
        expect([route, id, (answer as { code?: string } | null)?.code === "bot_limit"]).toEqual([route, id, needs]);
      }
    }
  });

  it("says so in the words and the key the app shows, with nothing of the call", async () => {
    expect(await say(limited({ off: ["setup"] }), "POST mcp-servers", { action: "add", name: "x", env: { KEY: "value" } })).toEqual({
      error: "This bot does not have mcp_server: it is off, or was left out, in this bot's settings",
      errorKey: "serverError.agents.botLimit", errorParams: { tool: "mcp_server" }, code: "bot_limit",
    });
  });

  it("goes by what the body asks for where one route serves several tools", async () => {
    const noPages = limited({ off: ["pages"] }), noCards = limited({ off: ["cards"] });
    for (const tool of ["show_html", "update_html"]) expect([tool, await say(noPages, "POST options-card", { tool }), await say(noCards, "POST options-card", { tool })]).toMatchObject([tool, { code: "bot_limit" }, null]);
    for (const tool of ["show_widget", "update_widget", "show_draft", undefined]) expect([tool, await say(noPages, "POST options-card", { tool }), await say(noCards, "POST options-card", { tool })]).toMatchObject([tool, null, { code: "bot_limit" }]);
    expect(await say(limited({ off: ["pages", "cards"] }), "POST options-card", { tool: "mcp_app" }), "what a connected server showed, reported by its own gate").toBeNull();
    const noCreate = limited({ scope: { deny: ["mcp:agents:create_trigger"] } });
    expect(await say(noCreate, "POST trigger-requests", { action: "create" })).toMatchObject({ code: "bot_limit" });
    expect((await say(noCreate, "POST trigger-requests", { action: "pause" }) as { code?: string } | null)?.code).not.toBe("bot_limit");
  });

  it("holds the bot's tool selection too, for its own tools and for the servers the route stands for", async () => {
    const only = limited({ scope: { allow: ["mcp:agents:list_bots", "mcp:browser:*", "mcp:data:data_sql"] } });
    expect(await say(only, "GET agents")).toBeNull();
    expect(await say(only, "POST coordinate-bots")).toMatchObject({ code: "bot_limit" });
    expect(await say(only, "POST x/post")).toMatchObject({ code: "bot_limit" });
    const run = (name: string) => ({ method: "tools/call", params: { name, arguments: {} } });
    expect(await say(only, "POST browser/mcp", run("browser_click"))).toBeNull();
    expect(await say(only, "POST data/mcp", run("data_sql"))).toBeNull();
    expect(await say(only, "POST data/mcp", run("data_load"))).toMatchObject({ code: "bot_limit", errorParams: { tool: "data_load" } });
    expect(await say(only, "POST data/mcp", { method: "tools/list" }), "listing is not a call").toBeNull();
    expect(await say(only, "POST data/mcp", { method: "tools/call" }), "a call that names nothing").toMatchObject({ code: "bot_limit" });
    expect(await say(only, "POST email/mcp", { method: "tools/list" }), "a server with nothing selected").toMatchObject({ code: "bot_limit" });
    expect(await say(limited({ scope: { allow: "all" } }), "GET agents"), "a selection that cannot be read").toMatchObject({ code: "bot_limit" });
  });

  it("holds the selection for asking for an app, by whichever server of apps the bot has", async () => {
    for (const route of ["POST connectors/request", "POST connectors/find"]) {
      expect([route, await say(limited({ scope: { deny: ["mcp:composio:COMPOSIO_MANAGE_CONNECTIONS", "mcp:own_apps:*"] } }), route)]).toMatchObject([route, { code: "bot_limit", errorParams: { tool: "COMPOSIO_MANAGE_CONNECTIONS" } }]);
      for (const server of ["composio", "own_apps"]) expect([route, server, await say(limited({ scope: { allow: [`mcp:${server}:*`] } }), route)]).toEqual([route, server, null]);
    }
  });

  it("lets a step of a saved flow look up only what its line says", async () => {
    const none = limited({ off: [...CAPABILITY_IDS], scope: { allow: [] } });
    for (const { route, use } of calls) {
      if ("none" in use) continue;
      const answer = await ask(none, route, { botId: "anas", actor: ANA, flowStep: true }, {});
      expect([route, answer === null]).toEqual([route, route === "GET agents" || route === "GET assignment-status"]);
    }
  });

  it("is refused where the bot's limits cannot be read, and leaves the engine's own calls alone", async () => {
    expect(await say(limited(null), "GET agents")).toMatchObject({ code: "bot_limit" });
    for (const route of ["POST hook", "POST tool-result", "POST tool-timing"]) expect([route, await say(limited({ off: [...CAPABILITY_IDS] }), route)]).toEqual([route, null]);
  });

  it("holds for what nobody connected to the bot as for what was turned off", async () => {
    const { withConnections } = readBy((bot, id) => bot.connections?.includes(id) === true);
    const having = (...connections: ConnectionId[]) => limited({ off: capabilitiesOff(withConnections<{ connections: ConnectionId[]; toolsOff?: readonly string[] }>({ connections })) });
    const bare = having(), joined = having("teamwork");
    expect(await say(bare, "GET agents")).toMatchObject({ code: "bot_limit" });
    expect(await say(joined, "GET agents")).toBeNull();
    expect(await say(joined, "POST pages/publish"), "each connection is its own").toMatchObject({ code: "bot_limit" });
  });

  it("holds for the structure's tool: looking and changing alike", async () => {
    for (const bot of [limited({ off: ["setup"] }), limited({ scope: { deny: ["mcp:agents:studio"] } })]) for (const route of ["GET studio", "POST studio"]) {
      expect([route, await say(bot, route)]).toMatchObject([route, { code: "bot_limit", errorParams: { tool: "studio" } }]);
    }
    for (const route of ["GET studio", "POST studio"]) expect([route, await say(limited({}), route)]).toEqual([route, null]);
  });
});

it("asks what a trigger's line saw only of a call that is about to go, and refuses the one that cannot be kept", async () => {
  const marked: string[] = [];
  let keeps = true;
  const turns = createInternalTurnGate({ limits: NO_LIMITS, people: { permissionsOf: (key) => new Set(key === ANA ? ["publish.create"] as const : []) }, bot: () => ({ createdBy: ANA }) as never, body: {} as never,
    lineReach: async (_turn, method, path) => { marked.push(`${method} ${path}`); return keeps; } });
  expect(await ask(turns, "POST pages/publish", { botId: "anas", actor: DIEGO })).toMatchObject({ code: "agent_permission" });
  expect(marked, "a call that was refused showed nothing").toEqual([]);
  expect(await ask(turns, "POST pages/publish", { botId: "anas", actor: ANA })).toBeNull();
  expect(await ask(turns, "GET agents", { botId: "anas", actor: ANA })).toBeNull();
  expect(marked).toEqual(["POST /api/internal/pages/publish", "GET /api/internal/agents"]);
  keeps = false;
  expect(await ask(turns, "GET agents", { botId: "anas", actor: ANA })).toMatchObject({ code: "line_unmarked" });
});


describe("speaking from the work of a trigger of a group (spec 2026-12-27-99, section 5)", () => {
  const turns = createInternalTurnGate({
    people: { permissionsOf: () => new Set(PERMISSIONS) }, bot: () => ({ createdBy: ANA }), limits: NO_LIMITS, body: BODY_DEPS,
    inGroup: () => true, speaks: (threadId) => { if (threadId === "unread") throw new Error("unread"); return threadId === "work"; },
  });
  const say = (threadId: string, action: string) => ask(turns, "POST messenger", { botId: "anas", threadId, actor: ANA }, { action, text: "Hi" });
  const refused = { error: NOT_IN_GROUP, code: "not_in_group" };

  it("is the one thing that conversation reaches of the messenger", async () => {
    expect(await say("work", "speak")).not.toEqual(refused);
    for (const action of ["transfer", "stop_messages", "report"]) expect(await say("work", action), action).toEqual(refused);
    expect(await say("group", "speak"), "a group's own turn").toEqual(refused);
    expect(await say("unread", "speak")).toEqual(refused);
  });

  it("leaves closed the computer, the browser, teammates, skills and the built-in connections of the bot", async () => {
    for (const route of ["POST computer/mcp", "POST computer/select", "POST browser/mcp", "POST vm-exec", "POST coordinate-bots", "POST skills/stage", "POST connectors/find", "POST images/generate"]) {
      expect(await ask(turns, route, { botId: "anas", threadId: "work", actor: ANA }, { action: "speak" }), route).toEqual(refused);
    }
  });
});
