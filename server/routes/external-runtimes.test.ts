import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";

import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createExternalRuntimeRoutes } from "./external-runtimes.ts";
import { PASS } from "./pass.ts";

const person = (permissions: string[], extra: object = {}) =>
  ({ kind: "session", principal: { permissions: new Set(permissions) }, session: { userId: "u1", ...extra } }) as unknown as RequestAuth;
const admin = person(["server.manage"]);
const KEY = "fixture-external-agent-secret-0123456789abcdef";
const ANA = `p_${"a".repeat(22)}`;

function setup() {
  const view = { id: "xa_1", origin: "app" as const, botId: "b1", threadId: "t1", name: "Desk", responsible: ANA, pausedReason: undefined };
  const agents = {
    list: vi.fn(() => [view, { ...view, id: "xa_f_b2", origin: "file" as const, responsible: undefined }]),
    register: vi.fn(() => view), assign: vi.fn(() => view), revoke: vi.fn(),
  };
  const audit = vi.fn();
  const route = createExternalRuntimeRoutes({
    agents, audit,
    nameOf: (key) => (key === ANA ? "Ana" : "Bia"),
    personId: (key) => (key === ANA ? "id-ana" : "id-bia"),
    people: () => [{ key: ANA, name: "Ana" }],
  });
  const call = async (method: string, path = "/api/external-agents", body?: object, auth: RequestAuth = admin) => {
    const out: { status?: number; body?: any } = {};
    const url = new URL(`http://x${path}`);
    const result = await route({
      req: { headers: { "content-type": "application/json" } } as unknown as IncomingMessage,
      res: { setHeader() {} } as unknown as ServerResponse,
      url, path: url.pathname, method, auth,
      json: ((_res: unknown, status: number, value: unknown) => { out.status = status; out.body = value; }) as never,
      readBody: (async () => body) as never,
    });
    return result === PASS ? "pass" as const : out;
  };
  return { call, agents, audit };
}

const register = { botId: "b1", name: "Desk", key: KEY, responsible: ANA };

describe("/api/external-agents", () => {
  it("is only for who manages the server, signed in", async () => {
    const { call, agents, audit } = setup();
    for (const auth of [person(["bots.manage"]), person(["server.manage"], { token: true }), { kind: "local" } as unknown as RequestAuth]) {
      for (const [method, path, body] of [["GET", "/api/external-agents", undefined], ["GET", "/api/external-agents/options?botId=b1", undefined],
        ["POST", "/api/external-agents", register], ["PATCH", "/api/external-agents/xa_1", { responsible: ANA }], ["DELETE", "/api/external-agents/xa_1", undefined]] as const) {
        expect(await call(method, path, body, auth)).toMatchObject({ status: 403 });
      }
    }
    expect([agents.list, agents.register, agents.assign, agents.revoke, audit].every((fn) => fn.mock.calls.length === 0)).toBe(true);
    expect(await call("GET", "/api/external-agents-x")).toBe("pass");
  });

  it("lists with the responsible's name, or none, and never a key", async () => {
    const { call } = setup();
    const answer = await call("GET") as { body: any };
    expect(answer.body.agents[0]).toMatchObject({ id: "xa_1", responsible: { key: ANA, name: "Ana" } });
    expect(answer.body.agents[1]).toMatchObject({ id: "xa_f_b2", origin: "file", responsible: null });
  });

  it("registers with the key in the body alone, and records it without the key", async () => {
    const { call, agents, audit } = setup();
    const answer = await call("POST", "/api/external-agents", register) as { status: number; body: unknown };
    expect(answer.status).toBe(201);
    expect(agents.register).toHaveBeenCalledWith({ botId: "b1", name: "Desk", token: KEY, responsible: ANA });
    expect(JSON.stringify(answer.body)).not.toContain(KEY);
    expect(audit).toHaveBeenCalledWith("u1", "agents.external-registered", { agent: "xa_1", bot: "b1", responsible: "id-ana" });
    expect(JSON.stringify(audit.mock.calls)).not.toContain(KEY);
  });

  it("offers the people who reach the bot, and takes no conversation from the request", async () => {
    const { call, agents } = setup();
    expect(await call("GET", "/api/external-agents/options?botId=b1")).toEqual({ status: 200, body: { people: [{ key: ANA, name: "Ana" }] } });
    expect(await call("POST", "/api/external-agents", { ...register, threadId: "t-other" })).toMatchObject({ status: 400 });
    expect(agents.register).not.toHaveBeenCalled();
  });

  it("answers a refusal without repeating what was sent", async () => {
    const { call, agents } = setup();
    agents.register.mockImplementation(() => { throw Object.assign(new Error("That key is already in use. Make a new one."), { status: 400 }); });
    const answer = await call("POST", "/api/external-agents", register) as { status: number; body: unknown };
    expect(answer.status).toBe(400);
    expect(JSON.stringify(answer.body)).not.toContain(KEY);
    expect(await call("POST", "/api/external-agents", { ...register, extra: KEY })).toMatchObject({ status: 400 });
    expect(JSON.stringify(await call("POST", "/api/external-agents", { ...register, key: 7 }))).not.toContain(KEY);
  });

  it("changes the responsible and revokes, each recorded", async () => {
    const { call, agents, audit } = setup();
    expect(await call("PATCH", "/api/external-agents/xa_1", { responsible: ANA })).toMatchObject({ status: 200 });
    expect(agents.assign).toHaveBeenCalledWith("xa_1", ANA);
    expect(audit).toHaveBeenLastCalledWith("u1", "agents.external-responsible", { agent: "xa_1", bot: "b1", responsible: "id-ana" });
    expect(await call("DELETE", "/api/external-agents/xa_1")).toMatchObject({ status: 200 });
    expect(agents.revoke).toHaveBeenCalledWith("xa_1");
    expect(audit).toHaveBeenLastCalledWith("u1", "agents.external-revoked", { agent: "xa_1", bot: "b1" });
    expect(await call("DELETE", "/api/external-agents/xa_none")).toMatchObject({ status: 404 });
  });
});

describe("/api/automations/external-agents", () => {
  const PATH = "/api/automations/external-agents";
  // personKey of a session: the fixture's sessions are told apart by their userId.
  const as = (userId: string, permissions: string[] = []) => person(permissions, { userId, identityPerson: true });

  it("lists only the agents this person is responsible for, with nothing of the others or of the key", async () => {
    const { call, agents, audit } = setup();
    agents.list.mockReturnValue([
      { id: "xa_1", origin: "app", botId: "b1", threadId: "t1", name: "Desk", responsible: personKeyOf("u1"), pausedReason: "author-lacks-access" as never },
      { id: "xa_2", origin: "app", botId: "b1", threadId: "t2", name: "Other", responsible: personKeyOf("u2"), pausedReason: undefined },
      { id: "xa_f_b2", origin: "file", botId: "b2", threadId: "t3", name: "Loose", responsible: undefined, pausedReason: undefined },
    ] as never);
    expect(await call("GET", PATH, undefined, as("u1"))).toEqual({ status: 200, body: { agents: [{ id: "xa_1", name: "Desk", botId: "b1", pausedReason: "author-lacks-access" }] } });
    // An administrator responsible for none sees none here, and nobody is told that others exist.
    expect(await call("GET", PATH, undefined, as("u3", ["server.manage"]))).toEqual({ status: 200, body: { agents: [] } });
    expect(await call("GET", PATH, undefined, { kind: "local" } as unknown as RequestAuth)).toEqual({ status: 200, body: { agents: [] } });
    expect(await call("POST", PATH, {}, as("u1"))).toMatchObject({ status: 405 });
    expect(audit).not.toHaveBeenCalled();
  });
});

