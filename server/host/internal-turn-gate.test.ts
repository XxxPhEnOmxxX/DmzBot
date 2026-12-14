// What a turn may call on the internal routes in server mode, with the real table and the real crossing of permissions.
import { describe, expect, it } from "vitest";

import { PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { INTERNAL_ROUTES } from "../identity/internal-route-permissions.ts";
import { createInternalTurnGate } from "./internal-turn-gate.ts";
import { createLateToolResults } from "./late-tool-results.ts";
import { turnRecordOf } from "./session-bearer.ts";

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa", DIEGO = "p_dddddddddddddddddddddd", GONE = "p_gggggggggggggggggggggg";

/** A server whose people hold these permissions, with one bot of Diego's and one nobody owns. */
function gate(held: Record<string, readonly Permission[]>) {
  return createInternalTurnGate({
    people: { permissionsOf: (key) => (held[key] ? new Set(held[key]) : null) },
    bot: (id) => (id === "diegos" ? { reportsTo: DIEGO } : id === "nobodys" ? {} : undefined),
  });
}
const ask = (turns: ReturnType<typeof gate>, route: string, capability: { botId: string; actor?: string }) => {
  const [method, path] = route.split(" ");
  return turns.refusal(capability, method!, `/api/internal/${path}`);
};

describe("a turn's call to an internal route", () => {
  it("is refused with the permission it lacks, in the words and the key the app shows", () => {
    expect(ask(gate({ [ANA]: ["rooms.create"], [DIEGO]: PERMISSIONS }), "POST pages/publish", { botId: "diegos", actor: ANA })).toEqual({
      error: "This action needs the permission publish.create",
      errorKey: "serverError.agents.permission",
      errorParams: { permission: "publish.create" },
      code: "agent_permission",
      permission: "publish.create",
    });
  });

  it("passes when whoever asked and the bot's owner both hold the permission, and not when either lacks it", () => {
    const both = gate({ [ANA]: ["publish.create"], [DIEGO]: ["publish.create"] });
    expect(ask(both, "POST pages/publish", { botId: "diegos", actor: ANA })).toBeNull();
    expect(ask(gate({ [ANA]: ["publish.create"], [DIEGO]: [] }), "POST pages/publish", { botId: "diegos", actor: ANA })).toMatchObject({ code: "agent_permission", permission: "publish.create" });
    expect(ask(gate({ [ANA]: [], [DIEGO]: ["publish.create"] }), "POST pages/publish", { botId: "diegos", actor: ANA })).toMatchObject({ code: "agent_permission", permission: "publish.create" });
  });

  it("is refused everything but chat when nobody asked for the turn, or whoever did is gone", () => {
    const turns = gate({ [DIEGO]: PERMISSIONS });
    for (const capability of [{ botId: "diegos" }, { botId: "diegos", actor: GONE }]) {
      expect(ask(turns, "POST pages/publish", capability)).toMatchObject({ code: "agent_permission" });
      expect(ask(turns, "GET agents", capability)).toBeNull();
    }
  });

  it("gives a bot nobody owns the permissions of use, never one of the administrative ones", () => {
    const turns = gate({ [ANA]: PERMISSIONS });
    expect(ask(turns, "POST create-room", { botId: "nobodys", actor: ANA })).toBeNull();
    expect(ask(turns, "POST vm-exec", { botId: "nobodys", actor: ANA })).toMatchObject({ permission: "bots.trust" });
  });

  it("needs every permission a body could ask for, where the body decides the exact one", () => {
    const route = "POST app-settings", capability = { botId: "diegos", actor: ANA };
    expect(ask(gate({ [ANA]: PERMISSIONS, [DIEGO]: PERMISSIONS }), route, capability)).toBeNull();
    expect(ask(gate({ [ANA]: ["server.manage"], [DIEGO]: PERMISSIONS }), route, capability)).toMatchObject({ permission: "providers.manage" });
    const noWebhooks = PERMISSIONS.filter((one) => one !== "webhooks.create");
    expect(ask(gate({ [ANA]: noWebhooks, [DIEGO]: PERMISSIONS }), "POST trigger-requests", capability)).toMatchObject({ permission: "webhooks.create" });
  });

  it("is refused where the table has no line, or the route is off", () => {
    const turns = gate({ [ANA]: PERMISSIONS, [DIEGO]: PERMISSIONS });
    for (const route of ["POST made-up", "DELETE threads", "POST phone/claim"]) expect([route, ask(turns, route, { botId: "diegos", actor: ANA })]).toEqual([route, expect.objectContaining({ code: "route_undeclared" })]);
  });

  it("is never judged in local mode, which has no people to ask about", () => {
    const local = createInternalTurnGate({ people: null, bot: () => undefined });
    for (const path of ["pages/publish", "made-up", "phone/claim", "vm-exec"]) expect(local.refusal({ botId: "b" }, "POST", `/api/internal/${path}`)).toBeNull();
  });
});

describe("the bearer of the engine's hooks", () => {
  const turns = gate({ [ANA]: PERMISSIONS, [DIEGO]: PERMISSIONS });
  const asking = INTERNAL_ROUTES.filter((line) => line.turn !== "chat" && line.turn !== "off").flatMap((line) => line.methods.map((method) => `${method} ${line.path.replace("/api/internal/", "")}`));

  it("grants none of a person's permissions while its turn runs, though the turn's other bearers do", () => {
    const live = { botId: "diegos", threadId: "t", kind: "hooks", actor: ANA }, agents = { ...live, kind: "agents" };
    expect(asking.length).toBeGreaterThan(20);
    for (const route of asking) {
      expect([route, ask(turns, route, turnRecordOf(agents))]).toEqual([route, null]);
      expect([route, ask(turns, route, turnRecordOf(live))]).toEqual([route, expect.objectContaining({ code: "agent_permission" })]);
    }
    expect(ask(turns, "POST hook", turnRecordOf(live))).toBeNull();
    expect(turnRecordOf(agents)).toEqual(agents);
  });

  it("grants none either in the minute after its turn ended", () => {
    const late = createLateToolResults();
    late.turnEnded({ threadId: "t", botId: "diegos", turnId: "1", token: "synthetic-hooks", toolUseIds: new Set(["call"]) });
    const ended = late.endedTurnCapability("Bearer synthetic-hooks")!;
    for (const route of asking) expect([route, ask(turns, route, ended)]).toEqual([route, expect.objectContaining({ code: "agent_permission" })]);
    expect(ask(turns, "POST hook", ended)).toBeNull();
  });
});

