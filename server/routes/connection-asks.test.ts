import { describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { createConnectionAskRoutes, type ConnectionAskRouteDeps } from "./connection-asks.ts";
import { PASS } from "./pass.ts";

const session = (more: object = {}) => ({ kind: "session", session: { userId: "u1", ...more } }) as unknown as RequestAuth;

async function call(auth: RequestAuth, method: string, path: string, body: unknown = { answer: "later" }) {
  const done: unknown[] = [];
  const view = { state: "open", title: "t", lines: [], may: true };
  const routes = createConnectionAskRoutes({
    asks: { view: async (_who, bot, item) => { done.push(["view", bot, item]); return view as never; }, answer: async (_who, bot, item, answer) => { done.push(["answer", bot, item, answer]); return view as never; } },
    connections: (_who, bot) => { done.push(["list", bot]); return { items: [], requests: [] }; },
    viewer: (() => ({ person: "p" })) as unknown as ConnectionAskRouteDeps["viewer"], language: () => "en",
  });
  const sent: { status?: number } = {};
  const answer = await routes({ method, path, auth, req: {}, res: { setHeader: () => {} }, readBody: async () => body, json: (_res: unknown, status: number) => { sent.status = status; return true; } } as never);
  return { status: answer === PASS ? "pass" : sent.status, done };
}

const PATH = "/api/bots/ana/connection-requests/mcp%3Acrm%20one";

describe("the connection card's route", () => {
  it("reads and answers for a person's own session, with the item as it was named", async () => {
    expect(await call(session(), "GET", PATH)).toEqual({ status: 200, done: [["view", "ana", "mcp:crm one"]] });
    expect(await call(session(), "POST", PATH, { answer: "connect", mark: "m" })).toEqual({ status: 200, done: [["answer", "ana", "mcp:crm one", { answer: "connect", mark: "m" }]] });
  });

  it("reads what a bot has for a person's own session alone", async () => {
    expect(await call(session(), "GET", "/api/bots/ana/connections")).toEqual({ status: 200, done: [["list", "ana"]] });
    expect(await call(session({ token: "api" }), "GET", "/api/bots/ana/connections")).toEqual({ status: 403, done: [] });
    expect((await call(session(), "POST", "/api/bots/ana/connections")).status).toBe("pass");
  });

  it("does nothing for a script's token, a bot's turn or a session of nobody", async () => {
    for (const auth of [session({ token: "api" }), { kind: "internal" } as unknown as RequestAuth, session({ userId: undefined })]) {
      expect(await call(auth, "POST", PATH, { answer: "connect", mark: "m" })).toEqual({ status: 403, done: [] });
    }
  });

  it("takes no other shape of answer, and leaves other paths alone", async () => {
    expect(await call(session(), "POST", PATH, { answer: "connect", mark: "m", items: ["computer"] })).toEqual({ status: 400, done: [] });
    expect((await call(session(), "DELETE", PATH)).status).toBe("pass");
    expect((await call(session(), "GET", "/api/bots/ana/connection-requests")).status).toBe("pass");
  });
});
