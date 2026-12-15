import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, expect, it } from "vitest";

import { type RequestAuth } from "../request-auth.ts";
import { BEN, session, teamInbox } from "../testing/team-inbox-fixture.ts";
import { createInboxRoutes } from "./inbox.ts";
import { type RouteContext } from "./table.ts";

const fixtures: Array<ReturnType<typeof teamInbox>> = [];
afterEach(() => { for (const made of fixtures.splice(0)) made.close(); });

function setup(options: Parameters<typeof teamInbox>[0] = {}) {
  const f = teamInbox(options);
  fixtures.push(f);
  const route = createInboxRoutes(f.team);
  const call = async (method: string, path: string, auth: RequestAuth = session(BEN.email)) => {
    const sent: { status?: number; body?: any } = {};
    const out = await route({
      req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL(path, "http://127.0.0.1"), path, method, auth,
      readBody: (async () => ({})) as RouteContext["readBody"],
      json: ((_res: ServerResponse, status: number, body: unknown) => { sent.status = status; sent.body = body; }) as RouteContext["json"],
    });
    return { out, ...sent };
  };
  return { f, call };
}



it("has no inbox off a team", async () => {
  const { call } = setup({ team: false });
  expect(await call("GET", "/api/inbox")).toMatchObject({ status: 404, body: { error: "There is no inbox here.", errorKey: "serverError.inbox.missing" } });
});


it("has no bulk read off a team", async () => {
  const { call } = setup({ team: false });
  expect(await call("POST", "/api/inbox/read-all")).toMatchObject({ status: 404, body: { errorKey: "serverError.inbox.missing" } });
});
