// The X card on a server: every signed-in person reads whether bots have X; the plan's count and the provider's account
// are for who manages providers.
import { describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { judgeRoute } from "../identity/route-gate.ts";
import type { ServiceCredential } from "../included-services.ts";
import type { RouteContext } from "./table.ts";
import { createXConnectorRoutes, X_STATUS_PATH } from "./x-connector.ts";

const PLAN: ServiceCredential = { token: "dmz_xd_plan_token", api: "https://cloud.example.test/x", included: true };
const USAGE = { calls: 312, max: 5_000, resetsAt: "2026-11-01T00:00:00.000Z" };

const person = (permissions: Permission[]) => ({ kind: "person" as const, permissions: new Set(permissions), credential: "browser" as const });

async function read(permissions: Permission[], deps: { plan?: ServiceCredential | null; unavailable?: boolean } = {}) {
  const usage = vi.fn(async () => USAGE);
  const plan = deps.plan === undefined ? PLAN : deps.plan;
  const handler = createXConnectorRoutes({ credential: () => plan, included: () => plan, unavailable: () => deps.unavailable === true, usage });
  let body: unknown;
  const url = new URL(`http://127.0.0.1${X_STATUS_PATH}`);
  await handler({
    path: url.pathname, url, method: "GET", res: { setHeader: vi.fn() },
    auth: { kind: "session", scopes: ["client"], principal: { permissions: new Set(permissions) } },
    json: (_res: unknown, _status: number, sent: unknown) => { body = sent; },
  } as unknown as RouteContext);
  return { body, usage };
}

describe("GET /api/x/status on a server", () => {
  it("is open to any signed-in person, to read and nothing else", () => {
    expect(judgeRoute("GET", X_STATUS_PATH, person([])).allow).toBe(true);
    for (const method of ["POST", "PUT", "DELETE"]) expect(judgeRoute(method, X_STATUS_PATH, person(["providers.manage"])).allow).toBe(false);
    expect(judgeRoute("GET", X_STATUS_PATH, { kind: "stranger" })).toMatchObject({ allow: false, status: 401 });
  });

  it("gives who manages providers the plan's month, and another person only whether bots have X", async () => {
    const manager = await read(["providers.manage"]);
    expect(manager.body).toEqual({ using: "included", ownKey: false, included: true, usage: USAGE });
    const other = await read(["bots.manage"]);
    expect(other.body).toEqual({ using: "included", ownKey: false, included: true });
    expect(other.usage).not.toHaveBeenCalled();
  });

  it("does not tell another person that the provider refused the account", async () => {
    expect((await read(["providers.manage"], { plan: null, unavailable: true })).body).toMatchObject({ unavailable: true });
    expect((await read([], { plan: null, unavailable: true })).body).toEqual({ using: null, ownKey: false, included: false });
  });
});
