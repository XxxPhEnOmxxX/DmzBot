import { describe, expect, it } from "vitest";

import type { LinkViews } from "../../shared/agent-link-view.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createAgentLinkRoutes } from "./agent-links.ts";
import { PASS, type RouteContext } from "./pass.ts";

const session = (email: string, token?: object) => ({ kind: "session", session: { email, userId: "u", ...(token ? { token } : {}) } }) as unknown as RequestAuth;
const LINKS: LinkViews = { links: [] };

function setup() {
  const asked: string[] = [];
  const done: unknown[] = [];
  const handler = createAgentLinkRoutes({
    views: async (auth) => { asked.push(auth.kind); return auth.kind === "session" && auth.session.email === "ana@example.test" ? LINKS : null; },
    act: (_auth, id, action) => { done.push([id, action]); return id === "l1"; },
    settings: (_auth, change) => { done.push(change); return true; },
  });
  const call = async (method: string, path: string, auth: RequestAuth, body: unknown = {}, type = "application/json") => {
    let sent: { status: number; body: unknown } | undefined;
    const answer = await handler({
      method, path, auth, req: { headers: { "content-type": type } }, res: { setHeader() {} }, url: new URL(`http://x${path}`), readBody: async () => body,
      json: (_res: unknown, status: number, body: unknown) => { sent = { status, body }; },
    } as unknown as RouteContext);
    return answer === PASS ? PASS : sent;
  };
  return { call, asked, done };
}

describe("the links between agents, for the web", () => {
  it("answers a signed-in person with their view", async () => {
    expect(await setup().call("GET", "/api/agent-links", session("ana@example.test"))).toEqual({ status: 200, body: LINKS });
  });

  it("refuses anyone who is not a person in their own browser", async () => {
    const { call, asked } = setup();
    for (const auth of [session("ana@example.test", { scopes: [] }), { kind: "turn" } as unknown as RequestAuth]) {
      expect(await call("GET", "/api/agent-links", auth)).toMatchObject({ status: 403 });
    }
    expect(asked).toEqual([]);
    expect(await call("GET", "/api/agent-links", session("stranger@example.test"))).toMatchObject({ status: 403 });
  });

  // Combining links between agents is the agent's, by conversation (ADR 0023, Q793): no route creates or changes one.
  it("has no way to invite, accept, approve or change a link", async () => {
    const { call } = setup();
    const ana = session("ana@example.test");
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect(await call(method, "/api/agent-links", ana)).toMatchObject({ status: 405 });
    for (const path of ["/api/agent-links/l1", "/api/agent-links/l1/accept", "/api/agent-links/l1/approve", "/api/agent-links/l1/invite", "/api/agent-links/l1/limit"]) {
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect(await call(method, path, ana)).toBe(PASS);
    }
  });

  it("pauses, resumes and undoes where the server says the viewer may, and refuses the rest alike", async () => {
    const { call, done } = setup();
    const ana = session("ana@example.test");
    for (const action of ["pause", "resume", "end"]) expect(await call("POST", `/api/agent-links/l1/${action}`, ana)).toEqual({ status: 200, body: { ok: true } });
    expect(await call("POST", "/api/agent-links/l2/end", ana)).toMatchObject({ status: 403 });
    expect(done).toEqual([["l1", "pause"], ["l1", "resume"], ["l1", "end"], ["l2", "end"]]);
    expect(await call("POST", "/api/agent-links/l1/end", session("ana@example.test", { scopes: [] }))).toMatchObject({ status: 403 });
    expect(await call("GET", "/api/agent-links/l1/end", ana)).toMatchObject({ status: 405 });
    expect(done).toHaveLength(4);
  });

  it("takes the installation's two settings, and nothing else", async () => {
    const { call, done } = setup();
    const ana = session("ana@example.test");
    expect(await call("PUT", "/api/agent-links/settings", ana, { policy: "admin", rounds: 9 })).toEqual({ status: 200, body: { ok: true } });
    for (const bad of [{}, { policy: "all" }, { rounds: 0 }, { rounds: 101 }, { rounds: 2, mode: "x" }]) {
      expect(await call("PUT", "/api/agent-links/settings", ana, bad)).toMatchObject({ status: 400 });
    }
    expect(await call("PUT", "/api/agent-links/settings", ana, { rounds: 2 }, "text/plain")).toMatchObject({ status: 415 });
    expect(await call("POST", "/api/agent-links/settings", ana, { rounds: 2 })).toMatchObject({ status: 405 });
    expect(done).toEqual([{ policy: "admin", rounds: 9 }]);
  });
});
