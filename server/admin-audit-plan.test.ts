import { describe, expect, it } from "vitest";

import { adminAuditPlan } from "./admin-audit-plan.ts";

describe("what counts as an administrator's change", () => {
  it("in server mode, a change on a route that asks for an administrative permission", () => {
    expect(adminAuditPlan("PUT", "/api/usage/budget", false, true)?.config).toBe(true);
    expect(adminAuditPlan("POST", "/api/instances/claude/install", false, true)?.config).toBe(true);
  });

  it("in server mode, an everyday permission's route is not one", () => {
    expect(adminAuditPlan("POST", "/api/routines", false, true)?.config ?? false).toBe(false);
  });

  it("reads and the server's own calls are never recorded", () => {
    expect(adminAuditPlan("GET", "/api/usage", false, true)).toBeNull();
    expect(adminAuditPlan("POST", "/api/internal/x", false, true)).toBeNull();
  });

  it("local mode keeps the admin scope as its rule", () => {
    expect(adminAuditPlan("POST", "/api/instances/claude/install", false)?.config).toBe(true);
    expect(adminAuditPlan("POST", "/api/routines", false)?.config ?? false).toBe(false);
  });
});
