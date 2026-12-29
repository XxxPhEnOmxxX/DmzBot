// What a turn may call on the internal routes in server mode, with the real table and the real crossing of permissions.
import { describe, expect, it } from "vitest";

import { PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { INTERNAL_ROUTES } from "../identity/internal-route-permissions.ts";
import { createInternalTurnGate } from "./internal-turn-gate.ts";
import { enterRequest, narrowedHere, narrowRequest } from "../request-context.ts";
import { createLateToolResults } from "./late-tool-results.ts";
import { NOT_IN_GROUP } from "./messenger-group-reach.ts";
import { turnRecordOf } from "./session-bearer.ts";

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa", DIEGO = "p_dddddddddddddddddddddd", GONE = "p_gggggggggggggggggggggg";

const BODY_DEPS = { triggerKind: () => "webhook" as const, settingNeeds: () => [], mcpServers: () => undefined, conversationOwner: () => null, ownBot: () => null, teamSkill: () => false };

/** A server whose people hold these permissions, with one bot of Diego's and one nobody owns. */
function gate(held: Record<string, readonly Permission[]>) {
  return createInternalTurnGate({
    people: { permissionsOf: (key) => (held[key] ? new Set(held[key]) : null) },
    bot: (id) => (id === "diegos" ? { reportsTo: DIEGO } : id === "anas" ? { createdBy: ANA } : id === "nobodys" ? {} : undefined),
    body: BODY_DEPS,
  });
}
const unread = async (): Promise<unknown> => { throw new Error("the body was read"); };
const ask = (turns: ReturnType<typeof gate>, route: string, capability: { botId: string; threadId?: string; actor?: string }, body?: unknown) => {
  const [method, path] = route.split(" ");
  return turns.refusal({ threadId: "t", ...capability }, method!, `/api/internal/${path}`, body === undefined ? unread : async () => body);
};

describe("a leader's conversation about what its group was asked", () => {
  const turns = createInternalTurnGate({
    people: { permissionsOf: () => new Set(PERMISSIONS) }, bot: () => ({ createdBy: ANA }), body: BODY_DEPS, givesOut: (threadId) => threadId === "lead",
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
    people: { permissionsOf: () => new Set(PERMISSIONS) }, bot: () => ({ createdBy: ANA }), body: { ...BODY_DEPS, contact: (threadId) => threadId === "group" || threadId === "unread" }, onRefused: (_turn, permission) => { refusals.push(permission); },
    inGroup: (threadId) => { if (threadId === "unread") throw new Error("unread"); return threadId === "group"; },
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
    expect((await openTo("other", ANA)).length).toBe(every.length);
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
    const turns = createInternalTurnGate({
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
    const turns = createInternalTurnGate({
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
