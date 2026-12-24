import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";

import type { AgentNetwork } from "../agent-network/policy.ts";
import { personKeyOf } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { destinationChange } from "../agent-network/destination-list.ts";
import { createAgentNetworkRoutes } from "./agent-network.ts";
import { PASS } from "./pass.ts";

const person = (permissions: string[], extra: object = {}) =>
  ({ kind: "session", principal: { permissions: new Set(permissions) }, session: { userId: "u1", ...extra } }) as unknown as RequestAuth;
const admin = person(["agents.network"]);

function setup(start: AgentNetwork = { mode: "free", destinations: [] }) {
  let policy = start;
  const record = vi.fn();
  const changed = vi.fn();
  const bots: Record<string, { networkAllow?: string[]; reportsTo?: string }> = { b1: { networkAllow: ["a.example.com"] }, b2: {} };
  const list = vi.fn(async (_opts: { cursor?: string; limit: number }) => ({ destinations: [{ host: "a.example.com", port: 443, bot: "b1", person: null, count: 2, lastAt: "2026-12-24T10:00:00.000Z" }], next: "n1" }));
  const route = createAgentNetworkRoutes({ policy: () => policy, save: (actor, next) => {
      record(actor, "agents.network-changed", { scope: "server", mode: next.mode, ...destinationChange(policy.destinations, next.destinations) });
      policy = next;
      changed();
    }, destinations: list,
    bot: (id) => bots[id], manages: (auth, id) => may(auth, "bots.manage") || (id === "b1" && auth.kind === "session" && auth.session.userId === "resp") });
  const call = async (method: string, path = "/api/agent-network", body?: object, auth: RequestAuth = admin) => {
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
  return { call, record, changed, list, bots, policy: () => policy };
}

describe("/api/agent-network", () => {
  it("answers the policy and leaves other paths alone", async () => {
    const { call } = setup();
    expect(await call("GET")).toEqual({ status: 200, body: { mode: "free", destinations: [] } });
    expect(await call("GET", "/api/agent-network-x")).toBe("pass");
  });

  it("is only for who holds agents.network, signed in", async () => {
    const { call, policy, list } = setup();
    for (const auth of [person(["bots.manage", "server.manage"]), person(["agents.network"], { token: true })]) {
      for (const [method, path] of [["GET", "/api/agent-network"], ["PUT", "/api/agent-network"], ["GET", "/api/agent-network/destinations"]] as const) {
        expect(await call(method, path, { mode: "allowlist", destinations: [] }, auth)).toMatchObject({ status: 403 });
      }
    }
    expect(policy()).toEqual({ mode: "free", destinations: [] });
    expect(list).not.toHaveBeenCalled();
  });

  it("saves a valid policy, records what changed and closes what the old one opened", async () => {
    const { call, record, changed, policy } = setup({ mode: "allowlist", destinations: ["old.example.com"] });
    const answer = await call("PUT", "/api/agent-network", { mode: "allowlist", destinations: [" API.example.com ", "*.cdn.example.com:443", "api.example.com"] });
    expect(answer).toEqual({ status: 200, body: { mode: "allowlist", destinations: ["api.example.com", "*.cdn.example.com:443"] } });
    expect(policy().destinations).toEqual(["api.example.com", "*.cdn.example.com:443"]);
    expect(record).toHaveBeenCalledWith("u1", "agents.network-changed", { scope: "server", mode: "allowlist", added: "api.example.com, *.cdn.example.com:443", removed: "old.example.com" });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it.each(["http://api.example.com/path", "10.0.0.5", "localhost", "*.10.0.0.1", ""])("refuses %j and saves nothing", async (destination) => {
    const { call, record, changed, policy } = setup();
    expect(await call("PUT", "/api/agent-network", { mode: "allowlist", destinations: ["ok.example.com", destination] }))
      .toMatchObject({ status: 400, body: { errorKey: "serverError.agents.invalidDestination" } });
    expect(policy()).toEqual({ mode: "free", destinations: [] });
    expect(record).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });

  it("refuses a body of another shape", async () => {
    const { call, policy } = setup();
    for (const body of [{ mode: "open", destinations: [] }, { mode: "free" }, { mode: "free", destinations: [], extra: 1 }]) {
      expect(await call("PUT", "/api/agent-network", body)).toMatchObject({ status: 400 });
    }
    expect(policy()).toEqual({ mode: "free", destinations: [] });
  });

  it("pages the destinations reached", async () => {
    const { call, list } = setup();
    expect(await call("GET", "/api/agent-network/destinations?cursor=abc&limit=10")).toMatchObject({ status: 200, body: { next: "n1", destinations: [{ host: "a.example.com" }] } });
    expect(list).toHaveBeenCalledWith({ cursor: "abc", limit: 10 });
    await call("GET", "/api/agent-network/destinations?limit=nope");
    expect(list).toHaveBeenLastCalledWith({ limit: 50 });
  });

  it("answers 405 to another method", async () => {
    const { call } = setup();
    expect(await call("DELETE")).toMatchObject({ status: 405 });
    expect(await call("POST", "/api/agent-network/destinations")).toMatchObject({ status: 405 });
  });
});

describe("GET /api/bots/:id/network", () => {
  const as = (userId: string, permissions: string[] = []) => person(permissions, { userId, identityPerson: true });

  it("answers the list to who may change it: agents.network and who manages the bot", async () => {
    const { call } = setup();
    for (const auth of [as("u1", ["agents.network"]), as("u2", ["bots.manage"]), as("resp")]) {
      expect(await call("GET", "/api/bots/b1/network", undefined, auth)).toEqual({ status: 200, body: { networkAllow: ["a.example.com"] } });
    }
    expect(await call("GET", "/api/bots/b2/network", undefined, as("u1", ["agents.network"]))).toEqual({ status: 200, body: { networkAllow: [] } });
  });

  it("tells the bot's owner who may not change it only that it is restricted", async () => {
    const { call, bots } = setup();
    bots.b1!.reportsTo = personKeyOf("u9");
    expect(await call("GET", "/api/bots/b1/network", undefined, as("u9"))).toEqual({ status: 200, body: { restricted: true } });
    bots.b2!.reportsTo = personKeyOf("u9");
    expect(await call("GET", "/api/bots/b2/network", undefined, as("u9"))).toEqual({ status: 200, body: { restricted: false } });
  });

  it("answers nobody else, an unknown bot, or another method", async () => {
    const { call } = setup();
    expect(await call("GET", "/api/bots/b1/network", undefined, as("u3"))).toMatchObject({ status: 403 });
    expect(await call("GET", "/api/bots/nope/network", undefined, as("u1", ["agents.network"]))).toMatchObject({ status: 404 });
    expect(await call("PUT", "/api/bots/b1/network", {}, as("u1", ["agents.network"]))).toMatchObject({ status: 405 });
  });
});
