import { describe, expect, it } from "vitest";

import type { LinkViews } from "../../shared/agent-link-view.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createAgentLinkRoutes } from "./agent-links.ts";
import { PASS, type RouteContext } from "./pass.ts";

const session = (email: string, token?: object) => ({ kind: "session", session: { email, userId: "u", ...(token ? { token } : {}) } }) as unknown as RequestAuth;
const LINKS: LinkViews = { links: [] };

function setup() {
  const asked: string[] = [];
  const handler = createAgentLinkRoutes({ views: async (auth) => { asked.push(auth.kind); return auth.kind === "session" && auth.session.email === "ana@example.test" ? LINKS : null; } });
  const call = async (method: string, path: string, auth: RequestAuth) => {
    let sent: { status: number; body: unknown } | undefined;
    const answer = await handler({
      method, path, auth, req: {}, res: { setHeader() {} }, url: new URL(`http://x${path}`), readBody: async () => ({}),
      json: (_res: unknown, status: number, body: unknown) => { sent = { status, body }; },
    } as unknown as RouteContext);
    return answer === PASS ? PASS : sent;
  };
  return { call, asked };
}

describe("the links between agents, for the web", () => {
  it("answers a signed-in person with their view", async () => {
    expect(await setup().call("GET", "/api/agent-links", session("ana@example.test"))).toEqual({ status: 200, body: LINKS });
  });

  it("refuses anyone who is not a person in their own browser", async () => {
    const { call, asked } = setup();
    for (const auth of [session("ana@example.test", { scopes: [] }), { kind: "loopback" } as unknown as RequestAuth]) {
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
});
