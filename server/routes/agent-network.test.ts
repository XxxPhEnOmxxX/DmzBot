import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";

import type { AgentNetwork } from "../agent-network/policy.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createAgentNetworkRoutes } from "./agent-network.ts";
import { PASS } from "./pass.ts";

const person = (permissions: string[], extra: object = {}) =>
  ({ kind: "session", principal: { permissions: new Set(permissions) }, session: { userId: "u1", ...extra } }) as unknown as RequestAuth;
const admin = person(["agents.network"]);

function setup(start: AgentNetwork = { mode: "free", destinations: [] }) {
  let policy = start;
  const record = vi.fn();
  const changed = vi.fn();
  const list = vi.fn(async (_opts: { cursor?: string; limit: number }) => ({ destinations: [{ host: "a.example.com", port: 443, bot: "b1", person: null, count: 2, lastAt: "2026-12-24T10:00:00.000Z" }], next: "n1" }));
  const route = createAgentNetworkRoutes({ policy: () => policy, save: (next) => { policy = next; }, record, changed, destinations: list });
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
  return { call, record, changed, list, policy: () => policy };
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
