import { describe, expect, it } from "vitest";

import type { LinkViews } from "../../shared/agent-link-view.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createAgentLinkRoutes } from "./agent-links.ts";
import { PASS, type RouteContext } from "./pass.ts";

const session = (email: string, token?: object) => ({ kind: "session", session: { email, userId: "u", ...(token ? { token } : {}) } }) as unknown as RequestAuth;
const LINKS: LinkViews = { links: [] };
const ASKERS = { groups: [{ id: "sales", name: "Sales" }], bots: [], people: [{ id: "bruno", name: "Bruno" }] };

function setup() {
  const asked: string[] = [];
  const done: unknown[] = [];
  const handler = createAgentLinkRoutes({
    views: async (auth) => { asked.push(auth.kind); return auth.kind === "session" && auth.session.email === "ana@example.test" ? LINKS : null; },
    act: (_auth, id, action) => { done.push([id, action]); return id === "l1"; },
    limit: (_auth, id, change) => { done.push([id, change]); return id === "l1"; },
    create: (_auth, input) => {
      done.push(input);
      const to = "toBot" in input ? input.toBot : input.toGroup;
      return to === "taken" ? "exists" : to === "stocking" || to === "billing" ? "ok" : "forbidden";
    },
    askers: (_auth, botId) => (botId === "billing" ? ASKERS : null),
    exchange: (_auth, id) => (id === "l1" ? [{ at: 1, request: "how many?" }] : null),
    requests: (_auth, id) => (id === "l1" ? [{ at: 1, from: "Ana", state: "answered" }] : null),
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

  // Which link each action may touch is the host's (view.ts `webActions`): between people's agents it is none (Q793).
  it("has no other way to touch a link", async () => {
    const { call, done } = setup();
    const ana = session("ana@example.test");
    for (const method of ["PUT", "PATCH", "DELETE"]) expect(await call(method, "/api/agent-links", ana)).toMatchObject({ status: 405 });
    for (const path of ["/api/agent-links/l1", "/api/agent-links/l1/invite", "/api/agent-links/l1/refuse", "/api/agent-links/l1/use"]) {
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect(await call(method, path, ana)).toBe(PASS);
    }
    expect(done).toEqual([]);
  });

  it("accepts, approves and limits through the same refusal as the rest", async () => {
    const { call, done } = setup();
    const ana = session("ana@example.test");
    for (const action of ["accept", "approve"]) expect(await call("POST", `/api/agent-links/l1/${action}`, ana)).toEqual({ status: 200, body: { ok: true } });
    expect(await call("POST", "/api/agent-links/l1/limit", ana, { can: ["ask"], rounds: 2, days: 30 })).toEqual({ status: 200, body: { ok: true } });
    expect(await call("POST", "/api/agent-links/l2/limit", ana, { rounds: 2 })).toMatchObject({ status: 403 });
    for (const bad of [{}, { rounds: 0 }, { rounds: 101 }, { days: 0 }, { can: [] }, { rounds: 2, use: ["gmail"] }]) {
      expect(await call("POST", "/api/agent-links/l1/limit", ana, bad)).toMatchObject({ status: 400 });
    }
    expect(done).toEqual([["l1", "accept"], ["l1", "approve"], ["l1", { can: ["ask"], rounds: 2, days: 30 }], ["l2", { rounds: 2 }]]);
    expect(await call("POST", "/api/agent-links/l1/limit", ana, { rounds: 2 }, "text/plain")).toMatchObject({ status: 415 });
  });

  it("combines two groups, naming only the groups and what may be asked", async () => {
    const { call, done } = setup();
    const ana = session("ana@example.test");
    const input = { fromGroup: "buying", toGroup: "stocking", allBots: true, can: ["ask", "work"] };
    expect(await call("POST", "/api/agent-links", ana, input)).toEqual({ status: 200, body: { ok: true } });
    expect(await call("POST", "/api/agent-links", ana, { fromGroup: "buying", toGroup: "taken" })).toMatchObject({ status: 409 });
    expect(await call("POST", "/api/agent-links", ana, { fromGroup: "buying", toGroup: "other" })).toMatchObject({ status: 403 });
    for (const bad of [{}, { fromGroup: "buying" }, { from: { kind: "person", id: "ana" }, to: { kind: "person", id: "bruno" } }, { ...input, fromPerson: "ana" }]) {
      expect(await call("POST", "/api/agent-links", ana, bad)).toMatchObject({ status: 400 });
    }
    expect(done).toHaveLength(3);
  });

  // Who may ask a shared bot (L6h): only who manages it, and the candidates are only what they already see (the host's).
  it("gives who may be let ask a shared bot, and one refusal for every other bot and viewer", async () => {
    const { call } = setup();
    const ana = session("ana@example.test");
    expect(await call("GET", "/api/agent-links/askers/billing", ana)).toEqual({ status: 200, body: ASKERS });
    expect(await call("GET", "/api/agent-links/askers/brunos-own", ana)).toEqual({ status: 403, body: { error: "forbidden" } });
    expect(await call("GET", "/api/agent-links/askers/billing", session("ana@example.test", { scopes: [] }))).toMatchObject({ status: 403 });
    expect(await call("POST", "/api/agent-links/askers/billing", ana)).toMatchObject({ status: 405 });
  });

  it("lets one kind of asker be named for a shared bot, and nothing that would link two people's agents", async () => {
    const { call, done } = setup();
    const ana = session("ana@example.test");
    for (const kind of ["group", "bot", "person"]) {
      expect(await call("POST", "/api/agent-links", ana, { toBot: "billing", from: { kind, id: "x" }, can: ["ask"] })).toEqual({ status: 200, body: { ok: true } });
    }
    expect(await call("POST", "/api/agent-links", ana, { toBot: "taken", from: { kind: "person", id: "x" } })).toMatchObject({ status: 409 });
    expect(await call("POST", "/api/agent-links", ana, { toBot: "brunos-own", from: { kind: "person", id: "x" } })).toMatchObject({ status: 403 });
    for (const bad of [{ toBot: "billing" }, { toBot: "billing", from: { kind: "external", id: "x" } }, { toBot: "billing", from: { kind: "person", id: "x" }, toGroup: "stocking" },
      { toBot: "billing", from: { kind: "group", id: "x", scope: "bots-all" } }, { toPerson: "bruno", from: { kind: "person", id: "x" } }, { toBot: "billing", from: { kind: "person", id: "x" }, use: ["gmail"] }]) {
      expect(await call("POST", "/api/agent-links", ana, bad), JSON.stringify(bad)).toMatchObject({ status: 400 });
    }
    expect(done).toHaveLength(5);
  });

  it("gives what was asked and answered, and one refusal for everyone and everything else", async () => {
    const { call } = setup();
    const ana = session("ana@example.test");
    expect(await call("GET", "/api/agent-links/l1/exchange", ana)).toEqual({ status: 200, body: { entries: [{ at: 1, request: "how many?" }] } });
    const refused = await call("GET", "/api/agent-links/l2/exchange", ana);
    expect(refused).toEqual({ status: 403, body: { error: "forbidden" } });
    expect(await call("GET", "/api/agent-links/nothing-there/exchange", ana)).toEqual(refused);
    expect(await call("GET", "/api/agent-links/l1/exchange", session("ana@example.test", { scopes: [] }))).toMatchObject({ status: 403 });
    expect(await call("POST", "/api/agent-links/l1/exchange", ana)).toMatchObject({ status: 405 });
  });

  it("gives the requests of a link to who may follow it, and refuses the rest alike", async () => {
    const { call } = setup();
    const ana = session("ana@example.test");
    expect(await call("GET", "/api/agent-links/l1/requests", ana)).toEqual({ status: 200, body: { requests: [{ at: 1, from: "Ana", state: "answered" }] } });
    const refused = await call("GET", "/api/agent-links/l2/requests", ana);
    expect(refused).toEqual({ status: 403, body: { error: "forbidden" } });
    expect(await call("GET", "/api/agent-links/nothing-there/requests", ana)).toEqual(refused);
    expect(await call("GET", "/api/agent-links/l1/requests", session("ana@example.test", { scopes: [] }))).toMatchObject({ status: 403 });
    expect(await call("POST", "/api/agent-links/l1/requests", ana)).toMatchObject({ status: 405 });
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
