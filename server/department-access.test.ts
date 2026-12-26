import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import type { RequestAuth } from "./request-auth.ts";
import { testSession } from "./testing/session.ts";
import { routeRule } from "./testing/route-rule.ts";
import { VisibleSet, type DepartmentRule, type VisibilityBot, type VisibilityGroup, type Viewer } from "./bot-visibility.ts";
import { DATA_DIR } from "./config.ts";
import { audienceOf, departmentHasExtraPeople, departmentLevel, departmentShares, mayManageDepartment, mayOpenDepartmentGroup } from "./department-access.ts";
import { callRoute } from "./routes/call-route.ts";
import { createTeamContextRoutes } from "./routes/team-context.ts";
import { readGeneralContext } from "./section-context.ts";

const MAYA = "maya@example.com", LEO = "leo@example.com";
const RULE: DepartmentRule = { audience: audienceOf, level: departmentLevel, shares: departmentShares, extraPeople: departmentHasExtraPeople };
/** A Team Cloud: every conversation here is the team's. */
const TEAM = { of: () => "team" as const, person: null };

const bot = (id: string, extra: Partial<VisibilityBot> & { hidden?: boolean; defaultBot?: unknown } = {}): VisibilityBot =>
  ({ id, threadId: `t-${id}`, section: "Sales", visibility: "admins", access: { everyone: "none", people: {} }, ...extra });
const member = (email: string): Viewer => ({ kind: "member", email });
const seen = (bots: VisibilityBot[], email: string, groups: VisibilityGroup[] = []) => new VisibleSet(bots, groups, member(email), undefined, TEAM, RULE);
/** A signed-in person: a member's everyday permissions, or `"admin"` for one who also holds bots.manage. */
const session = (email: string, role: "member" | "admin" = "member"): RequestAuth => {
  const auth = testSession({ email, permissions: role === "admin" ? ["bots.manage"] : "everyday" });
  if (auth.kind === "session") (auth.session as { membershipAuthority?: string }).membershipAuthority = "team";
  return auth;
};

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
});

describe("a department", () => {
  it("gives nobody outside bots.manage a bot, a level, a room or a say over it", () => {
    const bots = [bot("closer")];
    const room: VisibilityGroup = { id: "sales", threadId: "t-sales", memberIds: ["closer"], section: "Sales", defaultKind: "department", audienceFloor: "admins" };
    const set = seen(bots, MAYA, [room]);
    expect([set.bot("closer"), set.level("closer"), set.group("sales")]).toEqual([false, "none", false]);
    expect(departmentLevel(bots[0]!, MAYA)).toBe("none");
    expect(audienceOf(bots[0]!)).toBe("admins");
    expect([departmentShares(bots[0]!), departmentHasExtraPeople(bots[0]!)]).toEqual([false, false]);
    expect(mayManageDepartment(session(MAYA), "Sales")).toBe(false);
    expect(mayOpenDepartmentGroup(session(MAYA), "Sales")).toBe(false);
    expect(mayOpenDepartmentGroup(session("admin@example.com", "admin"), "Sales")).toBe(true);
  });
});

describe("the General context takes bots.manage", () => {
  it("lets any signed-in person reach the brief, whose handler decides", () => {
    expect(routeRule("PUT", "/api/general-context")).toBe("base");
    expect(routeRule("GET", "/api/general-context")).toBe("base");
  });

  it("gives the General context only to bots.manage", async () => {
    const routes = createTeamContextRoutes({ teamMemory: {} as never, mayManage: mayManageDepartment });
    const brief = (auth: RequestAuth, method = "PUT") => callRoute(routes, { method, path: "/api/general-context", auth, body: { text: "Close the quarter." } });
    expect((await brief(session(MAYA))).status).toBe(404);
    expect((await brief(session(MAYA), "GET")).status).toBe(404);
    expect((await brief(session(LEO, "admin"))).status).toBe(200);
    expect(readGeneralContext()?.text).toBe("Close the quarter.");
  });
});
