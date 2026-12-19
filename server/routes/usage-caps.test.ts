// The usage caps route refuses in words the app says in the person's language: who may change the caps is named by the
// permission, as the request gate does, and a malformed save or an unknown bot comes with its key beside the English.
import { describe, expect, it } from "vitest";
import { ownerTestSession } from "../testing/session.ts";

import type { UsageCapView } from "../host/usage-cap-gate.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteContext } from "./table.ts";
import { createUsageCapRoutes } from "./usage-caps.ts";

const admin = ownerTestSession();
// A signed-in person whose profile lacks usage.manage.
const member = { kind: "session", scopes: ["client"], session: { id: "s", userId: "u", identityPerson: true }, principal: { permissions: new Set(["bots.create"]) } } as unknown as RequestAuth;

function request(auth: RequestAuth, body: unknown, method = "PUT") {
  const sent: { status?: number; body?: unknown } = {};
  const context = {
    req: {} as RouteContext["req"], res: { setHeader: () => {} } as unknown as RouteContext["res"], url: new URL("http://x/api/usage/caps"),
    path: "/api/usage/caps", method, auth,
    json: ((_res: unknown, status: number, value: unknown) => { sent.status = status; sent.body = value; }) as unknown as RouteContext["json"],
    readBody: (async () => body) as unknown as RouteContext["readBody"],
  } as RouteContext;
  return { context, sent };
}

const saved: unknown[] = [];
const routes = createUsageCapRoutes({ view: () => ({}) as UsageCapView, botExists: (botId) => botId === "a", save: (caps) => { saved.push(caps); } });

describe("the usage caps route", () => {
  it("refuses who lacks Usage and limits by that permission, never as only the owner's", async () => {
    const { context, sent } = request(member, { server: { dailyUsd: 5 } });
    await routes(context);
    expect(sent).toEqual({ status: 403, body: {
      error: "forbidden: your profile does not include usage.manage", errorKey: "serverError.identity.permission", errorParams: { permission: "usage.manage" },
    } });
    expect(saved).toEqual([]);
  });

  it("keeps the English of a malformed save and of an unknown bot, with the key a client words them by", async () => {
    const malformed = request(admin, { stops: "sometimes" });
    await routes(malformed.context);
    expect(malformed.sent).toMatchObject({ status: 400, body: { errorKey: "serverError.usageCaps.invalid" } });
    expect((malformed.sent.body as { error: string }).error).toMatch(/^stops /);

    const unknown = request(admin, { bots: { zed: { dailyUsd: 1 } } });
    await routes(unknown.context);
    expect(unknown.sent).toEqual({ status: 404, body: { error: "No such bot: zed", errorKey: "serverError.usageCaps.noSuchBot", errorParams: { bot: "zed" } } });
    expect(saved).toEqual([]);
  });

  it("passes every other path", async () => {
    const { context } = request(admin, {}, "GET");
    expect(await routes({ ...context, path: "/api/usage/other" })).toBe(PASS);
  });
});
