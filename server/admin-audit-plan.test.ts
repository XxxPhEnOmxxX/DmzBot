import { describe, expect, it } from "vitest";

import { adminAuditPlan } from "./admin-audit-plan.ts";

describe("what counts as an administrator's change", () => {
  it("a change on a route that asks for an administrative permission", () => {
    expect(adminAuditPlan("PUT", "/api/usage/budget")?.config).toBe(true);
    expect(adminAuditPlan("POST", "/api/instances/claude/install")?.config).toBe(true);
  });

  it("an everyday permission's route is not one", () => {
    expect(adminAuditPlan("POST", "/api/routines")?.config ?? false).toBe(false);
  });

  it("reads and the server's own calls are never recorded", () => {
    expect(adminAuditPlan("GET", "/api/usage")).toBeNull();
    expect(adminAuditPlan("POST", "/api/internal/x")).toBeNull();
  });
});
