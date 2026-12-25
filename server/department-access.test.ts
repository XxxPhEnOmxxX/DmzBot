import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import type { RequestAuth } from "./request-auth.ts";
import { may } from "./request-auth.ts";
import { testSession } from "./testing/session.ts";
import { routeRule } from "./testing/route-rule.ts";
import { VisibleSet, type DepartmentRule, type VisibilityBot, type VisibilityGroup, type Viewer } from "./bot-visibility.ts";
import { DATA_DIR } from "./config.ts";
import { audienceOf, departmentHasExtraPeople, departmentLevel, departmentShares, mayManageDepartment, mayOpenDepartmentGroup } from "./department-access.ts";
import { callRoute } from "./routes/call-route.ts";
import { createSidebarSectionRoutes, type SidebarSectionRouteDeps } from "./routes/sidebar-sections.ts";
import { createTeamContextRoutes } from "./routes/team-context.ts";
import { ensureSections, readDepartmentMembers, readSectionContext, writeDepartmentMembers } from "./section-context.ts";

const MAYA = "maya@example.com", LEO = "leo@example.com", OUTSIDER = "sam@elsewhere.example";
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
  ensureSections(["Sales", "Support"]);
});

describe("a department's saved people list", () => {
  it("gives nobody a bot, a level, a room or a say over the department", () => {
    writeDepartmentMembers("Sales", [{ name: "Maya Chen", email: MAYA, lead: true }]);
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

describe("changing a department's people and brief takes bots.manage", () => {
  const broadcasts: string[] = [];
  const editable = new Set<string>(), moves: Array<[string, string[], string[]]> = [];
  const deps = (): SidebarSectionRouteDeps => ({
    store: { sections: ["Sales", "Support"], bot: () => undefined, updateTeamMembers: (section: string, add: string[], remove: string[]) => { moves.push([section, add, remove]); return { ok: true, bots: [] }; } } as unknown as SidebarSectionRouteDeps["store"],
    teamComputers: {} as SidebarSectionRouteDeps["teamComputers"],
    maxBots: 100,
    assertTeamComputerChangeIdle: () => {},
    wireBot: (record) => record as never,
    visibleFor: () => ({ everything: false, member: true, sections: () => ["Sales"] }),
    mayManage: mayManageDepartment,
    mayEditBot: (auth, botId) => auth.kind !== "session" || may(auth, "bots.manage") || editable.has(botId),
    peopleChanged: (section) => { broadcasts.push(section); },
  });
  const put = (auth: RequestAuth, section: string, people: unknown[]) =>
    callRoute(createSidebarSectionRoutes(deps()), { method: "PUT", path: `/api/sidebar-sections/members?section=${section}`, auth, body: { people } });

  beforeEach(() => {
    broadcasts.length = 0;
    moves.length = 0;
    editable.clear();
    writeDepartmentMembers("Sales", [{ name: "Maya Chen", email: MAYA, lead: true }, { name: "Leo", email: LEO }]);
    writeDepartmentMembers("Support", [{ name: "Leo", email: LEO }]);
  });

  it("lets any signed-in person reach the two routes, whose handlers decide", () => {
    expect(routeRule("PUT", "/api/sidebar-sections/members")).toBe("base");
    expect(routeRule("PUT", "/api/section-context")).toBe("base");
    expect(routeRule("GET", "/api/section-context")).toBe("base");
    for (const [method, path] of [["PATCH", "/api/sidebar-sections"], ["DELETE", "/api/sidebar-sections"], ["PUT", "/api/sidebar-sections/coordination"],
      ["POST", "/api/sidebar-sections"], ["PUT", "/api/sidebar-sections"], ["POST", "/api/team-memory"]] as const) {
      expect(routeRule(method, path), `${method} ${path}`).toBe("bots.manage");
    }
  });

  it("saves an admin's change and tells who sees the department's bots", async () => {
    const reply = await put(session(LEO, "admin"), "Sales", [{ name: "Maya Chen", email: MAYA, lead: true }]);
    expect(reply.status).toBe(200);
    expect(readDepartmentMembers("Sales").map((person) => person.email)).toEqual([MAYA]);
    expect(broadcasts).toEqual(["Sales"]);
  });

  it("refuses a member, on the list as Lead or not, as a missing department is refused", async () => {
    const before = readDepartmentMembers("Sales");
    for (const who of [MAYA, LEO, OUTSIDER]) expect((await put(session(who), "Sales", [])).status).toBe(404);
    expect(readDepartmentMembers("Sales")).toEqual(before);
    expect(broadcasts).toEqual([]);
  });

  it("keeps every person through a save, with their titles", async () => {
    writeDepartmentMembers("Sales", [{ name: "Priya (agency)" }, { name: "Sam", email: OUTSIDER, role: "Contractor" }]);
    const reply = await put(session(LEO, "admin"), "Sales", [...readDepartmentMembers("Sales"), { name: "Leo", email: LEO }]);
    expect(reply.status).toBe(200);
    expect(readDepartmentMembers("Sales").map((person) => person.name)).toEqual(["Priya (agency)", "Sam", "Leo"]);
    expect(readDepartmentMembers("Sales")[1]).toMatchObject({ email: OUTSIDER, role: "Contractor" });
  });

  it("lets only bots.manage move bots into and out of a department", async () => {
    const move = (auth: RequestAuth) => callRoute(createSidebarSectionRoutes(deps()), { method: "PUT", path: "/api/sidebar-sections/bots?section=Sales", auth, body: { addBotIds: ["quoter"], removeBotIds: [] } });
    editable.add("quoter");
    expect(routeRule("PUT", "/api/sidebar-sections/bots")).toBe("base");
    expect((await move(session(MAYA))).status).toBe(404);
    expect(moves).toEqual([]);
    expect((await move(session(LEO, "admin"))).status).toBe(200);
    expect(moves).toEqual([["Sales", ["quoter"], []]]);
  });

  it("lets only bots.manage read and write a department's brief", async () => {
    const routes = createTeamContextRoutes({ store: { sections: ["Sales", "Support"], bots: [], groups: [] }, teamMemory: {} as never, mayManage: mayManageDepartment });
    const brief = (auth: RequestAuth, method = "PUT") => callRoute(routes, { method, path: "/api/section-context?section=Sales", auth, body: { text: "Close the quarter." } });
    expect((await brief(session(MAYA))).status).toBe(404);
    expect((await brief(session(MAYA), "GET")).status).toBe(404);
    expect((await brief(session(LEO, "admin"))).status).toBe(200);
    expect(readSectionContext("Sales")?.text).toBe("Close the quarter.");
  });
});
