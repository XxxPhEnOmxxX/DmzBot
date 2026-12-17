// What a live turn's own auth may do (2026-12-14-26): it is no person and no local service, and holds nothing an owner or
// an admin holds. Every auth here is the one the gate itself answers a turn with.
import type { IncomingMessage } from "node:http";
import { describe, expect, it, vi } from "vitest";

import { codexLiveCallRefusal, azureLiveCallRefusal } from "./live-access.ts";
import { claudeSignInFor } from "./claude-sign-in-viewer.ts";
import { mayManageDepartment, mayOpenDepartmentGroup } from "./department-access.ts";
import { createLimitResumeAccess } from "./host/limit-resume-access.ts";
import { memberDeleteRefusal } from "./host/member-bots.ts";
import { placeInboxViewer } from "./host/place-inbox.ts";
import { createTeamOwners } from "./host/team-owners.ts";
import { createVisibilityHost } from "./host/visibility-host.ts";
import { mayMoveCustom, mayRunCommands, trustRefusal } from "./identity/trust-fields.ts";
import { findRoute } from "./identity/route-gate.ts";
import { ROUTE_PERMISSIONS } from "./identity/route-permissions.ts";
import { desktopMainMover } from "./move-back.ts";
import { may, mayOrAdminScope, ownerOrAdmin, resolveRequestAuth, type RequestAuth } from "./request-auth.ts";
import { createBotCreateRoutes } from "./routes/bots-create.ts";
import { createBotPatchRoutes } from "./routes/bot-patch.ts";
import { callRoute } from "./routes/call-route.ts";
import { createConfigRoutes } from "./routes/config.ts";
import { githubAudience } from "./routes/github-sign-in.ts";
import { secretAnswerRefusal } from "./routes/secret-cards.ts";
import { createXConnectorRoutes } from "./routes/x-connector.ts";

vi.stubEnv("DMZ_MODE", "server");

const TURN_PATH = "/api/internal/hook";

/** The auth the gate answers a live turn's bearer with. */
function turnAuth(): RequestAuth {
  const req = { method: "POST", headers: { authorization: "Bearer turn" }, socket: { remoteAddress: "127.0.0.1", remoteFamily: "IPv4" } } as unknown as IncomingMessage;
  const { auth } = resolveRequestAuth(req, {
    identity: {} as never, sessions: {} as never, cookieName: "c", streamPath: "/api/events",
    url: new URL(TURN_PATH, "http://127.0.0.1"), turnBearer: () => true,
  });
  return auth!;
}

describe("a live turn's auth", () => {
  const turn = turnAuth();

  it("is its own kind, with no scopes and no trust", () => {
    expect(turn).toEqual({ kind: "turn" });
  });

  it("is only ever asked for on the internal routes", () => {
    const rows = ROUTE_PERMISSIONS.filter((row) => row.rule === "turn");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.path.startsWith("/api/internal/"), row.path).toBe(true);
    expect(findRoute("POST", TURN_PATH)?.rule).toBe("turn");
  });

  it("is neither owner nor admin", () => {
    expect([may(turn, "bots.manage"), may(turn, "server.manage"), mayOrAdminScope(turn, "bots.manage"), ownerOrAdmin(turn)]).toEqual([false, false, false, false]);
    expect([mayOpenDepartmentGroup(turn, "Ops"), mayManageDepartment(turn, "Ops")]).toEqual([false, false]);
    expect(desktopMainMover(turn, { desktopManaged: true, managed: false })).toBe(false);
    expect(claudeSignInFor(turn, {}, false)).toBe("in-app");
    expect(githubAudience(turn, false)).toBeNull();
    expect(codexLiveCallRefusal(turn, true)).not.toBeNull();
    expect(azureLiveCallRefusal(turn, { othersOnLoopback: false })).not.toBeNull();
  });

  it("does not see everything", () => {
    const host = createVisibilityHost({ perPerson: true, store: () => ({}) as never, audiencesFor: () => undefined, threadsReferencing: () => [], routines: () => null });
    expect(host.viewerFor(turn)).toEqual({ kind: "member" });
  });

  it("answers no secret card, even of a conversation nobody shares", () => {
    expect(secretAnswerRefusal(turn, { shared: false, owner: null, starter: null, person: null })).not.toBeNull();
  });

  it("has no inbox", () => {
    expect(placeInboxViewer(turn)).toEqual({ kind: "nobody" });
  });

  it("owns no bot's questions, and stays a local service to the team's lists", () => {
    const owners = createTeamOwners({
      store: () => ({}) as never, audienceOf: () => "team", starters: { get: () => undefined, set: () => {} },
      serverPeople: { active: () => [], isActive: () => true }, sees: () => false,
    });
    expect(owners.viewer(turn)).toMatchObject({ person: null, admin: false, service: true });
  });

  it("sets no trust field, starts no program and moves nothing into Custom", () => {
    expect(trustRefusal(turn, { computer: "local" })).toBe("computer");
    expect([mayRunCommands(turn), mayMoveCustom(turn)]).toEqual([false, false]);
  });

  it("deletes no bot, and continues nobody's limited work", () => {
    expect(memberDeleteRefusal(turn)).not.toBeNull();
    const access = createLimitResumeAccess({ visibleFor: () => ({ bot: () => true, thread: () => true }) as never, turnPerson: () => null, privateTo: () => null, bot: () => null } as never);
    expect(access.member(turn)).toBe(true);
    expect(access.refusal(turn, "bot", "thread")).toMatchObject({ status: 403 });
  });

  it("changes no server setting", async () => {
    const reply = await callRoute(createConfigRoutes({} as never), { method: "PUT", path: "/api/config", body: { profile: { name: "Turn" } }, auth: turn });
    expect(reply.status).toBe(403);
  });

  it("makes no bot through the person's route", async () => {
    const reply = await callRoute(createBotCreateRoutes({ routines: () => null } as never), { method: "POST", path: "/api/bots", body: { name: "Turn" }, auth: turn });
    expect(reply.status).toBe(403);
  });

  it("changes no bot's setup through the person's route", async () => {
    const routes = createBotPatchRoutes({ routines: () => null, levelOf: () => "none", store: { bot: () => ({ id: "b" }) } } as never);
    const reply = await callRoute(routes, { method: "PATCH", path: "/api/bots/b", body: { name: "Turn" }, auth: turn });
    expect(reply.status).toBe(403);
  });

  it("reads nothing that is for who manages providers", async () => {
    const routes = createXConnectorRoutes({ credential: () => null, included: () => null, unavailable: () => true });
    let body: unknown;
    const url = new URL("/api/x/status", "http://127.0.0.1");
    await routes({ req: {} as never, res: { setHeader: () => {} } as never, url, path: url.pathname, method: "GET", auth: turn, json: (_res, _status, sent) => { body = sent; }, readBody: async () => ({}) });
    expect(body).not.toHaveProperty("unavailable");
  });
});
