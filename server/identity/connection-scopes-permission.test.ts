// Who may choose who connects a server or an app (2026-12-17-21, PR 2): whoever manages connectors, and that permission
// opens nothing else under /api/team.
import { describe, expect, it } from "vitest";

import { PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { judgeRoute } from "./route-gate.ts";

const person = (...permissions: Permission[]) => ({ kind: "person" as const, permissions: new Set(permissions), credential: "browser" as const });
const may = (method: string, path: string, ...permissions: Permission[]) => judgeRoute(method, path, person(...permissions)).allow;
const SCOPES = "/api/team/connection-scopes";

describe("choosing who connects", () => {
  it("is for whoever manages connectors, not for who only manages the server", () => {
    expect(may("PUT", SCOPES, "connectors.manage")).toBe(true);
    expect(judgeRoute("PUT", SCOPES, person("server.manage"))).toMatchObject({ allow: false, status: 403, permission: "connectors.manage" });
    expect(may("PUT", SCOPES)).toBe(false);
    expect(may("PUT", SCOPES, ...PERMISSIONS.filter((permission) => permission !== "connectors.manage"))).toBe(false);
  });

  it("opens no other setting of the server with that permission", () => {
    for (const [method, path] of [["POST", SCOPES], ["DELETE", SCOPES], ["PUT", `${SCOPES}/more`], ["PUT", "/api/team"], ["PUT", "/api/team/settings"], ["POST", "/api/team/pairing"]] as const) {
      expect(may(method, path, "connectors.manage"), `${method} ${path}`).toBe(false);
    }
  });
});
