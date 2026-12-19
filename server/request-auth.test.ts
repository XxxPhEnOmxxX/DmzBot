import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  clearSessionCookie,
  fromBrowser,
  adminOnlyBotSetting,
  botProfileSettings,
  clientBotPatchViolation,
  clientGroupPatchViolation,
  ipcPeer,
  may,
  isAllowedOrigin,
  isLoopbackHost,
  isProxied,
  isSameOrigin,
  provesSameOrigin,
  parseCookies,
  requestOrigin,
  requestSource,
  requiredScope,
  resolveLoopbackTrust,
  resolveRequestAuth,
  sanitizeSource,
  serializeSessionCookie,
  sessionCookieName,
} from "./request-auth.ts";
import { createSessionShell } from "./identity/session-record.ts";
import { IDENTITY_SESSION_COOKIE } from "./identity/server-mode.ts";
import { createIdentityGate, createSession, endSession } from "./identity/sessions.ts";
import { activePerson, manualClock, temporaryIdentity } from "./identity/test-fixtures.ts";

const shell = createSessionShell();

function request(headers: Record<string, string>, method = "GET"): IncomingMessage {
  // SAFETY: the resolver reads only headers and method; a bare object is the whole contract here
  return { headers, method } as unknown as IncomingMessage;
}

describe("loopback rules (moved from the server entry, behaviour unchanged)", () => {
  it("accepts localhost, 127.x and ::1 with or without a port", () => {
    for (const host of ["localhost", "localhost:8799", "127.0.0.1", "127.9.9.9:80", "[::1]", "[::1]:8799", "LOCALHOST"]) {
      expect(isLoopbackHost(host), host).toBe(true);
    }
    for (const host of ["", "example.com", "127.0.0.1:x", "[::1]x", "100.64.0.1:8799", "localhost.evil.com", "[fe80::1]"]) {
      expect(isLoopbackHost(host), host).toBe(false);
    }
  });
  it("allows absent origins and loopback origins only", () => {
    expect(isAllowedOrigin(undefined)).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:8799")).toBe(true);
    expect(isAllowedOrigin("https://localhost")).toBe(true);
    expect(isAllowedOrigin("https://evil.example")).toBe(false);
    expect(isAllowedOrigin("ftp://localhost")).toBe(false);
    expect(isAllowedOrigin("not a url")).toBe(false);
  });
});

describe("origin and cookies", () => {
  it("derives the request origin from Host and the proxy's scheme", () => {
    expect(requestOrigin(request({ host: "bots.example.com" }))).toBe("http://bots.example.com");
    expect(requestOrigin(request({ host: "Bots.Example.com", "x-forwarded-proto": "https" }))).toBe("https://bots.example.com");
    expect(requestOrigin(request({ host: "a:8799", "x-forwarded-proto": "https, http" }))).toBe("https://a:8799");
    expect(requestOrigin(request({}))).toBeNull();
  });
  it("treats absent or matching Origin as same-origin, anything else as foreign", () => {
    expect(isSameOrigin(request({ host: "a.example" }))).toBe(true);
    expect(isSameOrigin(request({ host: "a.example", origin: "http://a.example" }))).toBe(true);
    expect(isSameOrigin(request({ host: "a.example", "x-forwarded-proto": "https", origin: "https://a.example" }))).toBe(true);
    expect(isSameOrigin(request({ host: "a.example", origin: "https://evil.example" }))).toBe(false);
  });
  it("parses cookies and names the session cookie per port and environment", () => {
    expect(parseCookies("a=1; dmz_session_8799_abc=tok; b = 2")).toEqual(new Map([["a", "1"], ["dmz_session_8799_abc", "tok"], ["b", "2"]]));
    expect(parseCookies(undefined).size).toBe(0);
    expect(sessionCookieName(8799, "3f2a-uuid-like-id")).toBe("dmz_session_8799_3f2auuidlike");
    expect(serializeSessionCookie("c", "t", { secure: true, maxAgeSeconds: 60 })).toBe("c=t; Path=/; HttpOnly; SameSite=Lax; Max-Age=60; Secure");
    expect(serializeSessionCookie("c", "t", { secure: false, maxAgeSeconds: 60 })).not.toContain("Secure");
    expect(clearSessionCookie("c")).toContain("Max-Age=0");
  });
});

describe("request source for the lockout", () => {
  const withPeer = (peer: string, headers: Record<string, string>) =>
    // SAFETY: only headers and the socket peer are read
    ({ headers, method: "POST", socket: { remoteAddress: peer } }) as unknown as IncomingMessage;
  it("takes the LAST forwarded hop, only from a proxy on this machine, and sanitises it", () => {
    expect(requestSource(withPeer("127.0.0.1", { "x-forwarded-for": "1.2.3.4, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(requestSource(withPeer("::ffff:127.0.0.1", { "x-forwarded-for": "203.0.113.9" }))).toBe("203.0.113.9");
    expect(requestSource(withPeer("127.0.0.1", {}))).toBe("127.0.0.1");
    expect(requestSource(withPeer("100.64.0.7", { "x-forwarded-for": "1.1.1.1" }))).toBe("100.64.0.7");
    expect(requestSource(withPeer("127.0.0.1", { "x-forwarded-for": "evil\n\u0007 <script>" + "x".repeat(200) }))).toMatch(/^[\w.:%[\]-]{1,64}$/);
    expect(sanitizeSource("")).toBe("unknown");
  });
});

describe("scopes", () => {
  it("lets signed-in clients fork bot and room conversations without opening other task actions", () => {
    for (const path of ["/api/bots/bot-1/tasks/thread-1/forks", "/api/groups/room-1/tasks/thread-1/forks"]) {
      expect(requiredScope("POST", path), path).toBe("client");
      for (const method of ["GET", "PATCH", "DELETE"]) expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
      expect(requiredScope("POST", `${path}/extra`)).toBe("admin");
    }
  });

  it("keys a Skill Burger's scope on its real name, so an encoded separator cannot open a sub-path to a client", () => {
    for (const method of ["GET", "PATCH", "DELETE"] as const) expect(requiredScope(method, "/api/skill-burgers/deploy-prod"), method).toBe("client");
    expect(requiredScope("POST", "/api/skill-burgers/deploy-prod/paths")).toBe("client");
    for (const [method, path] of [
      ["POST", "/api/skill-burgers/deploy-prod%2Fpaths"],
      ["GET", "/api/skill-burgers/deploy-prod%2Fruns"],
      ["GET", "/api/skill-burgers/deploy-prod%2Ffix"],
      ["GET", "/api/skill-burgers/deploy%2Dprod%2Fruns"],
      ["GET", "/api/skill-burgers/deploy-prod/runs"],
      ["GET", "/api/skill-burgers/Deploy-Prod"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
  });

  it("lets a member reach a connection card's authorize, whose handler decides who may sign in, and nothing past it", () => {
    for (const [method, path] of [
      ["POST", "/api/bots/bot-1/connector-cards/card-1/authorize"],
      ["GET", "/api/bots/bot-1/connector-cards/card-1/status"],
      ["POST", "/api/bots/bot-1/connector-cards/card-1/dismiss"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("client");
    for (const [method, path] of [
      ["GET", "/api/bots/bot-1/connector-cards/card-1/authorize"],
      ["POST", "/api/bots/bot-1/connector-cards/card-1/authorize/extra"],
      ["POST", "/api/connectors/gmail/authorize"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
  });

  it("lets a client read a bot's Data and nothing that runs, changes or exports it", () => {
    for (const [method, path] of [
      ["GET", "/api/bots/bot-1/data"],
      ["POST", "/api/bots/bot-1/data/page"],
      ["GET", "/api/bots/bot-1/data/cards/c_12/image"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("client");
    for (const [method, path] of [
      ["POST", "/api/bots/bot-1/data/run"],
      ["POST", "/api/bots/bot-1/data/cancel"],
      ["POST", "/api/bots/bot-1/data/export"],
      ["PATCH", "/api/bots/bot-1/data/cards/c_12"],
      ["DELETE", "/api/bots/bot-1/data/cards/c_12"],
      ["GET", "/api/bots/bot-1/data/tables/orders/stats"],
      ["GET", "/api/bots/bot-1/data/tables/orders/histogram"],
      ["POST", "/api/bots/bot-1/data"],
      ["GET", "/api/bots/bot-1/data/page"],
      ["POST", "/api/bots/bot-1/data/cards/c_12/image"],
      ["GET", "/api/bots/bot-1/data/cards/x/image"],
      ["GET", "/api/bots/bot-1/data/cards/c_12/image/extra"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
  });

  it("keeps a card's \"Use a saved one\" an admin's, since picking one lets a bot use a Vault item", () => {
    for (const [method, path] of [
      ["GET", "/api/bots/bot-1/secret-cards/card-1/saved"],
      ["POST", "/api/bots/bot-1/secret-cards/card-1/use"],
      ["GET", "/api/bots/bot-1/sign-in-cards/card-1/saved-logins"],
      ["POST", "/api/bots/bot-1/sign-in-cards/card-1/use-login"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
  });

  it("keeps the attachments clear to the owner: a client may read one file, never empty the store", () => {
    for (const method of ["GET", "POST"]) expect(requiredScope(method, "/api/attachment-storage"), method).toBe("admin");
    expect(requiredScope("GET", "/api/attachments/a1b2.png")).toBe("client");
  });

  it("allows clients to list and read notifications with exactly the feed's methods and paths", () => {
    for (const [method, path] of [
      ["GET", "/api/notifications"],
      ["POST", "/api/notifications/read-all"],
      ["POST", "/api/notifications/n-1/read"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("client");
    for (const [method, path] of [
      ["POST", "/api/notifications"], ["DELETE", "/api/notifications"],
      ["GET", "/api/notifications/read-all"], ["PUT", "/api/notifications/read-all"],
      ["GET", "/api/notifications/n-1/read"], ["DELETE", "/api/notifications/n-1/read"],
      ["POST", "/api/notifications/n-1/read/extra"], ["GET", "/api/notifications/extra"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
  });

  it("keeps full backups, credentials and replacement behind admin scope", () => {
    for (const path of ["status", "export", "upload", "preview", "restore", "client-state", "download/123"]) {
      for (const method of ["GET", "POST", "DELETE"]) expect(requiredScope(method, `/api/workspace-backup/${path}`)).toBe("admin");
    }
  });
  it("is default deny: chat, approvals, rooms, attachments, routines and own session are client; everything else admin", () => {
    for (const [method, path] of [
      ["POST", "/api/bots/x/messages"], ["POST", "/api/bots/x/respond"], ["POST", "/api/threads/t/respond"],
      ["POST", "/api/threads/t/undo"], ["POST", "/api/bots/x/compact"], ["POST", "/api/bots/x/tasks/t/title"],
      ["PATCH", "/api/bots/x/cards/m"], ["POST", "/api/groups/g/messages"], ["PATCH", "/api/groups/g"],
      ["PATCH", "/api/bots/x"], ["PATCH", "/api/bots/x/profile"], ["POST", "/api/attachments"], ["PUT", "/api/bots/order"],
      ["GET", "/api/attachments/a.png"], ["POST", "/api/routines"], ["POST", "/api/routines/r/run"],
      ["POST", "/api/routine-runs/seen-all"], ["POST", "/api/inbox/read-all"],
      ["GET", "/api/bots"], ["GET", "/api/threads/t/messages"], ["GET", "/api/threads/t/goals"], ["GET", "/api/search"], ["GET", "/api/events"],
      ["GET", "/api/config"], ["GET", "/api/webhooks"], ["POST", "/api/tts/speak"],
      ["GET", "/api/auth/session"], ["POST", "/api/auth/stream-ticket"], ["POST", "/api/auth/logout"],
      ["GET", "/api/bots/x/slack-management"], ["GET", "/api/bots/x/library"],
      ["POST", "/api/bots/x/sign-in-cards/m/done"], ["POST", "/api/bots/x/sign-in-cards/m/cancel"], ["POST", "/api/bots/x/sign-in-cards/m/save-login"],
      ["GET", "/api/bots/x/sign-in-cards/m/save-login"],
      ["GET", "/api/bots/x/browser/live"], ["POST", "/api/bots/x/browser/action"],
      ["GET", "/api/threads/t/messages/m/app"], ["GET", "/api/threads/t/messages/m/app/download"], ["POST", "/api/bots/x/apps/m/rpc"], ["POST", "/api/bots/x/apps/m/context"],
      ["POST", "/api/bots/x/queue/q/steer"], ["POST", "/api/groups/g/queue/q/steer"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("client");
    for (const [method, path] of [
      ["POST", "/api/cli-test"], ["GET", "/api/cli-candidates"], ["PATCH", "/api/instances/claude"],
      ["POST", "/api/bots/x/computer/exec"], ["POST", "/api/bots/x/computer/join"], ["POST", "/api/local-computer/run"],
      ["POST", "/api/bots/x/local-computer/join"], ["POST", "/api/bots/x/local-computer/screenshot"],
      ["GET", "/api/computers/boxes"], ["POST", "/api/computers/boxes/bx_23456789/delete"],
      ["POST", "/api/webhooks"], ["POST", "/api/webhooks/w/rotate"], ["POST", "/api/bots/x/skills"], ["PATCH", "/api/bots/x/skills/s"],
      ["PATCH", "/api/bots/x/model"], ["PATCH", "/api/groups/g/setup"], ["POST", "/api/teams/import"], ["POST", "/api/share/import"], ["POST", "/api/share/export"],
      ["POST", "/api/team-library/github"],
      ["GET", "/api/bots/x/memory"], ["PUT", "/api/bots/x/memory"], ["PUT", "/api/sidebar-sections/coordination"], ["PUT", "/api/groups/order"], ["GET", "/api/threads/t/events"],
      ["GET", "/api/mcp/servers"], ["POST", "/api/mcp/servers"], ["GET", "/api/bots/x/mcp-servers"], ["POST", "/api/connectors/slack/authorize"],
      ["POST", "/api/bots/x/slack-management"], ["GET", "/api/bots/x/slack-management/extra"], ["POST", "/api/bots/x/library"], ["GET", "/api/bots/x/library/extra"],
      ["PUT", "/api/config"], ["POST", "/api/auth/pairing"], ["GET", "/api/auth/sessions"], ["DELETE", "/api/auth/sessions/abc"],
      ["POST", "/api/live/session"], ["POST", "/api/live/call/end"], ["GET", "/api/live/call"], ["PATCH", "/api/live/settings"],
      ["POST", "/api/live/device-revoked"],
      ["POST", "/api/auth/pair"],
      ["GET", "/api/something-new"],
      ["POST", "/api/bots/x/sign-in-cards/m/provide"], ["POST", "/api/browser-engine/install"],
      ["GET", "/api/logins"], ["POST", "/api/logins"], ["PATCH", "/api/logins/l1"], ["DELETE", "/api/logins/l1"],
      ["POST", "/api/logins/1password"], ["POST", "/api/logins/1password/refresh"], ["DELETE", "/api/logins/1password"],
      ["POST", "/api/vault/secrets"], ["PATCH", "/api/vault/secrets/s1"], ["GET", "/api/vault/secrets/s1"], ["DELETE", "/api/vault/secrets"],
      ["POST", "/api/threads/t/messages/m/app"], ["GET", "/api/bots/x/apps/m/rpc"], ["POST", "/api/bots/x/apps/m/delete"],
      ["POST", "/api/bots/x/apps/m/rpc/extra"], ["DELETE", "/api/bots/x/apps/m/context"],
      ["PATCH", "/api/logins/1password/vaults/v1"], ["GET", "/api/bots/x/sign-in-cards/m/done"],
      ["GET", "/api/bots/x/queue/q/steer"], ["POST", "/api/bots/x/queue/q/steer/more"], ["POST", "/api/groups/g/queue/q/steer/more"],
      ["POST", "/api/tts/voices/add"], ["GET", "/api/inbox/read-all"], ["PUT", "/api/inbox/read-all"], ["POST", "/api/inbox/read-all/extra"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
  });

  it("lets any signed-in client read instance capabilities (queueing) so bots can be steered", () => {
    expect(requiredScope("GET", "/api/instances")).toBe("client");
  });

  it("lets a Team Cloud member reach only their own connections; who connects what stays an admin's", () => {
    for (const [method, path] of [
      ["GET", "/api/team/my-connections"], ["POST", "/api/team/my-connections/apps/gmail/connect"], ["DELETE", "/api/team/my-connections/apps/gmail"],
      ["POST", "/api/team/my-connections/mcp/mail/sign-in"], ["PUT", "/api/team/my-connections/mcp/mail/key"], ["DELETE", "/api/team/my-connections/mcp/mail"],
      ["GET", "/api/vault"], ["DELETE", "/api/vault/secrets/s1"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("client");
    for (const [method, path] of [
      ["PUT", "/api/team/connection-scopes"], ["GET", "/api/team/my-connections/mcp/mail/key"], ["POST", "/api/team/my-connections/apps/gmail"],
      ["POST", "/api/connectors/gmail/authorize"], ["POST", "/api/mcp/servers/mail/sign-in"],
    ] as const) expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
  });

  it("limits a client's bot and room edits to display fields, naming the field it refused", () => {
    const look = { avatarId: "estacao-ipe.joca.chef", avatarCrop: "mascot" };
    expect(clientBotPatchViolation(look)).toBeNull();
    expect(clientBotPatchViolation(look, false, true)).toBe("avatarId");
    expect(clientBotPatchViolation(look, true, true)).toBeNull();
    expect(clientBotPatchViolation({ lastImageCrop: "square" })).toBe("lastImageCrop");
    expect(clientBotPatchViolation({ unread: true })).toBeNull();
    expect(clientBotPatchViolation({ pinned: true, color: "green" })).toBeNull();
    expect(clientBotPatchViolation({ avatarCrop: "mascot", avatarZoom: 1, avatarFocusX: 0.5, avatarFocusY: 0.5, avatarUrl: null })).toBeNull();
    expect(clientBotPatchViolation({ avatarCrop: "square", name: "Renamed" })).toBe("name");
    expect(clientBotPatchViolation({ unread: true, autoApprove: true })).toBe("autoApprove");
    expect(clientBotPatchViolation({ cwd: "/" })).toBe("cwd");
    // X research counts against the Cloud plan's X calls: a paired phone may not switch it on.
    expect(clientBotPatchViolation({ xResearch: true })).toBe("xResearch");
    expect(clientBotPatchViolation({ recordBrowserSteps: true })).toBe("recordBrowserSteps");
    expect(clientBotPatchViolation([])).toBe("body");
    // A Team Cloud member changes no team bot's look, which everyone sees; their own DmzBot's they do.
    expect(clientBotPatchViolation({ color: "blue" }, false, true)).toBe("color");
    expect(clientBotPatchViolation({ avatarUrl: null }, false, true)).toBe("avatarUrl");
    expect(clientBotPatchViolation({ mascotBody: "cursor" }, false, true)).toBe("mascotBody");
    expect(clientBotPatchViolation({ unread: false, pinned: true }, false, true)).toBeNull();
    expect(clientBotPatchViolation({ color: "blue", name: "Mine" }, true, true)).toBeNull();
    expect(clientGroupPatchViolation({ name: "Ops", unread: false, turnTimeoutMinutes: 30 })).toBeNull();
    expect(clientGroupPatchViolation({ cwd: "/tmp" })).toBe("cwd");
    expect(clientGroupPatchViolation({ memberIds: [] })).toBe("memberIds");
  });

  it("refuses a session without the admin scope a bot's move into or out of a department", () => {
    expect(clientBotPatchViolation({ section: "Work" }, false, true)).toBe("section");
    expect(clientBotPatchViolation({ section: "" }, false, true)).toBe("section");
    for (const method of ["POST", "PUT"]) expect(requiredScope(method, "/api/sidebar-sections"), method).toBe("admin");
  });

  it("lets a bot's maker without the admin scope say who it is and how it looks, never what it may do or whom it directs", () => {
    const profile = { name: "Scout", title: "Trips", soul: "Plans trips.", color: "teal", avatarCrop: "square", voice: "alloy", modelSelection: { instanceId: "claude", model: "m" } };
    expect(adminOnlyBotSetting(profile)).toBeNull();
    for (const field of ["approvalMode", "autoApprove", "alwaysAllow", "chiefOfStaff", "managedSections", "computer", "cwd",
      "mcpServers", "browserProfile", "toolScope", "composio", "browser", "section", "visibility", "reportsTo", "preset", "defaultBot", "installedPackage"]) {
      expect(adminOnlyBotSetting({ ...profile, [field]: true }), field).toBe(field);
      expect(botProfileSettings({ ...profile, [field]: true }), field).toEqual(profile);
    }
  });
});

describe("resolveRequestAuth in server mode: sessions come from identity.db", () => {
  let identity: ReturnType<typeof temporaryIdentity>;
  let clock: ReturnType<typeof manualClock>;
  let gate: ReturnType<typeof createIdentityGate>;
  const cookieName = "dmz_session_8799_env";
  const HOST = "bots.example.com";
  /** What a browser on the server's own page sends. */
  const ownPage = { host: HOST, "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.9", origin: `https://${HOST}`, "sec-fetch-site": "same-origin" };
  const resolve = (headers: Record<string, string>, path = "/api/bots", method = "GET") =>
    resolveRequestAuth(request(headers, method), { sessions: shell, identity: gate, cookieName, streamPath: "/api/events", url: new URL(path, "http://x") });
  /** The owner is one person per server; the other profiles take as many as asked. */
  let owner: ReturnType<typeof activePerson> | undefined;
  const personOf = (role: "owner" | "admin" | "member") =>
    role === "owner" ? (owner ??= activePerson(identity.db, "owner@example.test", "owner")) : activePerson(identity.db, `${role}-${Math.random().toString(36).slice(2)}@example.test`, role);
  const signIn = (role: "owner" | "admin" | "member" = "owner", verified = true) =>
    createSession(identity.db, { person: personOf(role), deviceId: null, verified }, clock.now());
  const cookieOf = (token: string) => `${IDENTITY_SESSION_COOKIE}=${token}`;
  const expiresAt = (id: string) => Number(identity.db.prepare("SELECT expires_at AS at FROM sessions WHERE id = ?").get(id)!.at);
  const scriptToken = (role: "owner" | "admin" | "member" = "owner", permissions = "") => {
    const token = `dmzt_synthetic-${Math.random().toString(36).slice(2)}`;
    const person = personOf(role);
    identity.db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, scopes, created_at, expires_at, permissions) VALUES (?, ?, 'ci', ?, 'dmzt_sy', 'client', 0, ?, ?)")
      .run(token.slice(-8), person.id, createHash("sha256").update(token).digest("hex"), clock.now() + 60_000, permissions);
    return token;
  };

  beforeEach(() => {
    identity = temporaryIdentity();
    owner = undefined;
    clock = manualClock(Date.now());
    gate = createIdentityGate(identity.db, clock.now);
  });
  afterEach(() => identity.close());

  it("keeps an owner-only page to a person who may publish: an anonymous or member's request is refused", () => {
    const path = `/api/published-pages/${"a".repeat(32)}`;
    expect(resolve({ host: HOST }, path)).toMatchObject({ auth: null, status: 401 });
    expect(resolve({ ...ownPage, cookie: cookieOf(signIn("member").token) }, path)).toMatchObject({ auth: null, status: 403, refusal: { code: "permission", permission: "publish.create" } });
    expect(resolve({ ...ownPage, cookie: cookieOf(signIn("owner").token) }, path).auth).toMatchObject({ kind: "session", via: "cookie" });
  });

  it("rejects an ended session's cookie, bearer and ticket without falling back to anything else", () => {
    const owner = signIn("owner");
    const ticket = gate.issueTicket(owner.id).ticket;
    expect(resolve({ ...ownPage, cookie: cookieOf(owner.token) }).auth?.kind).toBe("session");
    endSession(identity.db, owner.id, "session_role_changed", clock.now());
    for (const host of [HOST, "localhost"]) {
      expect(resolve({ ...ownPage, host, cookie: cookieOf(owner.token) })).toMatchObject({ auth: null, status: 401, code: "session_role_changed" });
      expect(resolve({ host }, `/api/events?ticket=${ticket}`)).toMatchObject({ auth: null, status: 401 });
    }
    expect(resolve({ host: "localhost", authorization: `Bearer ${owner.token}` })).toMatchObject({ auth: null, status: 401 });
    expect(resolve({ host: "localhost" })).toMatchObject({ auth: null, status: 401 });
  });

  it("renews a session only for a request that passed the origin and permission checks", () => {
    const { token, id } = signIn("member", false);
    const first = expiresAt(id);
    clock.advance(10 * 60_000);
    const csrf = resolve({ ...ownPage, cookie: cookieOf(token), origin: "https://evil.example" }, "/api/bots", "POST");
    expect(csrf.error).toBe("forbidden: cross-origin request");
    expect(expiresAt(id)).toBe(first);
    const overReach = resolve({ ...ownPage, cookie: cookieOf(token) }, "/api/keys/test", "POST");
    expect(overReach.status).toBe(403);
    expect(expiresAt(id)).toBe(first);
    const { ticket } = gate.issueTicket(id);
    const stream = resolve({ host: HOST }, `/api/events?ticket=${ticket}`);
    expect(stream.auth?.kind === "session" && stream.auth.via).toBe("ticket");
    expect(expiresAt(id)).toBe(first);
    expect(resolve({ ...ownPage, cookie: cookieOf(token) }).auth?.kind).toBe("session");
    expect(expiresAt(id)).toBeGreaterThan(first);
    clock.advance(31 * 24 * 60 * 60_000);
    expect(resolve({ ...ownPage, cookie: cookieOf(token) })).toMatchObject({ auth: null, status: 401, code: "session_expired" });
  });

  it("admits a script token's bearer from any host and reports how it authenticated", () => {
    const r = resolve({ host: "100.64.0.9:8799", authorization: `Bearer ${scriptToken()}` });
    expect(r.auth?.kind).toBe("session");
    expect(r.auth?.kind === "session" && r.auth.via).toBe("bearer");
  });

  it("never grants loopback trust to a request that came through a proxy, and a session still works through it", () => {
    const { token } = signIn("owner");
    expect(resolve({ ...ownPage, host: "localhost", origin: "https://localhost", cookie: cookieOf(token) }).auth?.kind).toBe("session");
    expect(resolve({ host: "localhost", "x-forwarded-for": "203.0.113.9", authorization: `Bearer ${scriptToken()}` }).auth?.kind).toBe("session");
    expect(resolve({ host: "localhost", "x-forwarded-for": "203.0.113.9" })).toMatchObject({ auth: null, status: 401 });
  });

  it("admits the cookie only same-origin, so a foreign page cannot ride it", () => {
    const { token } = signIn();
    expect(resolve({ ...ownPage, cookie: cookieOf(token) }).auth?.kind).toBe("session");
    const csrf = resolve({ ...ownPage, cookie: cookieOf(token), origin: "https://evil.example" }, "/api/bots", "POST");
    expect(csrf.auth).toBeNull();
    expect(csrf.status).toBe(403);
    expect(csrf.error).toBe("forbidden: cross-origin request");
  });

  it("never takes the name X-Forwarded-Host gives as its own", () => {
    const { token } = signIn();
    const forwarded = (origin: string) => ({
      host: "dmz-u-1.homes.example", "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.9", "x-forwarded-host": "dmz-u-1.fly.dev",
      cookie: cookieOf(token), origin,
    });
    expect(resolve(forwarded("https://dmz-u-1.fly.dev"), "/api/bots", "POST")).toMatchObject({ auth: null, status: 403, error: "forbidden: cross-origin request" });
    expect(isSameOrigin(request({ host: "dmz-u-1.homes.example", "x-forwarded-proto": "https", "x-forwarded-host": "dmz-u-1.fly.dev", origin: "https://dmz-u-1.fly.dev" }))).toBe(false);
  });

  it("lets a browser session make changes only when the browser says the request is its own page's", () => {
    const { token } = signIn("owner");
    const cloud = { host: "dmz-u-0123456789ab.fly.dev", "x-forwarded-proto": "https", cookie: cookieOf(token) };
    expect(resolve(cloud).auth?.kind).toBe("session");
    expect(resolve({ ...cloud, origin: "https://dmz-u-0123456789ab.fly.dev" }, "/api/bots", "POST").auth?.kind).toBe("session");
    expect(resolve({ ...cloud, "sec-fetch-site": "same-origin" }, "/api/bots", "DELETE").auth?.kind).toBe("session");
    for (const [headers, method] of [[{}, "POST"], [{}, "PUT"], [{}, "PATCH"], [{}, "DELETE"], [{ "sec-fetch-site": "none" }, "POST"], [{ "sec-fetch-site": "cross-site" }, "POST"],
      [{ "sec-fetch-site": "same-site" }, "POST"], [{ origin: "https://evil.example", "sec-fetch-site": "same-origin" }, "POST"]] as const) {
      const refused = resolve({ ...cloud, ...headers }, "/api/bots", method);
      expect(refused.auth, `${method} ${JSON.stringify(headers)}`).toBeNull();
      expect(refused.status).toBe(403);
    }
    expect(resolve(cloud, "/api/bots", "POST").error).toBe("forbidden: this browser's session makes changes only from its own page");
    const connectorRefresh = "/api/bots/bot-1/connector-cards/card-1/status";
    const notItsPage: Record<string, string>[] = [{}, { "sec-fetch-site": "same-site" }, { "sec-fetch-site": "cross-site" }, { origin: "https://evil.example" }];
    for (const headers of notItsPage) {
      expect(resolve({ ...cloud, ...headers }, connectorRefresh, "GET").auth, JSON.stringify(headers)).toBeNull();
    }
    expect(resolve({ ...cloud, "sec-fetch-site": "same-origin" }, connectorRefresh, "GET").auth?.kind).toBe("session");
    expect(resolve({ ...cloud, "sec-fetch-site": "same-site" }, "/api/bots", "GET").auth?.kind).toBe("session");
    // A script token is no browser: it asks no page's proof.
    expect(resolve({ host: "dmz-u-0123456789ab.fly.dev", "x-forwarded-proto": "https", authorization: `Bearer ${scriptToken("owner", "routines.create")}` }, "/api/routines", "POST")).toMatchObject({ auth: { kind: "session", via: "bearer" } });
    expect(provesSameOrigin(request({ host: "a.example", origin: "http://a.example" }))).toBe(true);
    expect(provesSameOrigin(request({ host: "a.example" }))).toBe(false);
    expect(provesSameOrigin(request({ host: "a.example", origin: "https://evil.example", "sec-fetch-site": "same-origin" }))).toBe(false);
  });

  it("accepts a stream ticket on the event stream only, once", () => {
    const { id } = signIn();
    const { ticket } = gate.issueTicket(id);
    expect(resolve({ host: HOST }, `/api/events?ticket=${ticket}`).auth?.kind).toBe("session");
    expect(resolve({ host: HOST }, `/api/events?ticket=${ticket}`).status).toBe(401);
    const { ticket: other } = gate.issueTicket(id);
    expect(resolve({ host: HOST }, `/api/bots?ticket=${other}`).auth).toBeNull();
  });

  it("enforces permissions: a member cannot manage connectors or write config, an owner can", () => {
    const member = { ...ownPage, cookie: cookieOf(signIn("member").token) };
    const owner = { ...ownPage, cookie: cookieOf(signIn("owner").token) };
    for (const [path, method] of [["/api/mcp/servers/github/test", "POST"], ["/api/config/anything", "PUT"], ["/api/config", "PATCH"]] as const) {
      expect(resolve(member, path, method), `${method} ${path}`).toMatchObject({ auth: null, status: 403 });
    }
    expect(resolve(member, "/api/bots").auth?.kind).toBe("session");
    expect(resolve(owner, "/api/mcp/servers/github/test", "POST").auth?.kind).toBe("session");
    expect(resolve(owner, "/api/config", "PATCH").auth?.kind).toBe("session");
  });

  it.each([
    ["GET", "/api/settings/custom-domain"],
    ["POST", "/api/settings/custom-domain"],
    ["DELETE", "/api/settings/custom-domain"],
    ["GET", "/api/usage?from=2026-09-01&to=2026-09-30"],
    ["GET", "/api/usage.csv?from=2026-09-01&to=2026-09-30"],
    ["GET", "/api/usage/insights?from=2026-09-01&to=2026-09-30"],
    ["POST", "/api/keys/test"],
    ["GET", "/api/computers/usage"],
  ])("requires a permission a member lacks for server Settings: %s %s", (method, path) => {
    expect(requiredScope(method, path.split("?")[0]!)).toBe("admin");
    const member = signIn("member").token;
    const owner = signIn("owner").token;
    const headers = { host: HOST, "x-forwarded-proto": "https", origin: `https://${HOST}` };
    const denied = resolve({ ...headers, cookie: cookieOf(member) }, path, method);
    expect(denied.auth).toBeNull();
    expect(denied.status).toBe(403);
    expect(denied.refusal).toMatchObject({ code: "permission" });
    expect(resolve({ ...headers, cookie: cookieOf(owner) }, path, method).auth?.kind).toBe("session");
    expect(resolve(headers, path, method).auth).toBeNull();
  });

  it("explains a dead credential instead of silently falling back, even on loopback", () => {
    const { token, id } = signIn();
    endSession(identity.db, id, "session_revoked", clock.now());
    expect(resolve({ ...ownPage, cookie: cookieOf(token) })).toMatchObject({ status: 401, code: "session_revoked", errorKey: "serverError.auth.sessionExpired" });
    expect(resolve({ host: "127.0.0.1:8799", origin: "http://127.0.0.1:8799", "sec-fetch-site": "same-origin", cookie: cookieOf(token) }))
      .toMatchObject({ auth: null, status: 401, code: "session_revoked" });
    const never = resolve({ ...ownPage, cookie: cookieOf(`dmz_sess_${"x".repeat(43)}`) });
    expect(never).toMatchObject({ status: 401, code: "session_unknown", errorKey: "serverError.auth.sessionExpired" });
    expect(never.error).toMatch(/pair this device again/);
    expect(resolve({ host: HOST }, "/api/events?ticket=dmz_tick_gone").code).toBeUndefined();
  });

  it("still admits a signed-in browser on this machine's own address", () => {
    const { token } = signIn();
    const ownUi = { host: "127.0.0.1:8799", origin: "http://127.0.0.1:8799", "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
    expect(resolve({ ...ownUi, cookie: cookieOf(token) }).auth?.kind).toBe("session");
  });
});


describe("an IPC listener (a proxy on a unix socket) is remote by construction", () => {
  // SAFETY: only headers, method and the socket peer are read; a unix-socket peer has no address
  const overSocket = (headers: Record<string, string>) => ({ headers, method: "GET", socket: {} }) as unknown as IncomingMessage;

  it("counts as proxied whatever the headers say; a bare mock without a socket does not", () => {
    expect(ipcPeer(overSocket({ host: "127.0.0.1:8799" }))).toBe(true);
    expect(isProxied(overSocket({ host: "localhost" }))).toBe(true);
    expect(ipcPeer(request({ host: "127.0.0.1:8799" }))).toBe(false);
    expect(isProxied(request({ host: "127.0.0.1:8799" }))).toBe(false);
  });

  it("attributes pairing attempts to the address the tunnel forwarded", () => {
    expect(requestSource(overSocket({ "x-forwarded-for": "203.0.113.9" }))).toBe("203.0.113.9");
    expect(requestSource(overSocket({}))).toBe("unknown");
  });
});

describe("a browser on this machine is not the owner", () => {
  // What Chrome sends: Sec-Fetch-* on every request to a loopback address, Origin on every WebSocket handshake.
  const page = { host: "127.0.0.1:8799", "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "empty" };
  const navigation = { host: "127.0.0.1:8799", "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", "sec-fetch-user": "?1" };
  const socket = { host: "127.0.0.1:8799", origin: "http://localhost:3000", upgrade: "websocket", connection: "Upgrade" };
  const ownUi = { host: "127.0.0.1:8799", origin: "http://127.0.0.1:8799", "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };

  it("tells a browser request from a command-line one", () => {
    for (const headers of [page, navigation, socket, ownUi, { host: "localhost", "sec-fetch-dest": "image" }]) expect(fromBrowser(request(headers)), JSON.stringify(headers)).toBe(true);
    const programs: Record<string, string>[] = [
      { host: "127.0.0.1:8799" }, { host: "127.0.0.1:8799", origin: "http://127.0.0.1:8799" }, { host: "127.0.0.1:8799", upgrade: "websocket" },
      { host: "127.0.0.1:8799", "x-dmzbot-cli": "1" },
      // Node's fetch.
      { host: "127.0.0.1:8799", "sec-fetch-mode": "cors", "accept-language": "*", "user-agent": "node" },
    ];
    for (const headers of programs) {
      expect(fromBrowser(request(headers)), JSON.stringify(headers)).toBe(false);
    }
  });
});

describe("server mode: this machine is never the owner", () => {
  const pick = (env: NodeJS.ProcessEnv, flags: { fromSource?: boolean } = {}) =>
    resolveLoopbackTrust({ env, ...flags });

  it("gives loopback no trust at all, whatever else would have made it the owner or a service", () => {
    for (const flags of [{}, { fromSource: true }]) {
      const trust = pick({ DMZ_MODE: "server", DMZ_DEV_TRUST_LOCAL_BROWSER: "1" }, flags);
      expect(trust.trust).toBe("none");
      expect(trust.localBrowsers).toBe(false);
    }
    expect(pick({ DMZ_MODE: "server", DMZ_LOOPBACK_TRUST: "owner" }).trust).toBe("none");
    expect(pick({ DMZ_MODE: "server", DMZ_LOOPBACK_TRUST: "service" }).trust).toBe("none");
  });
});

describe("may: what a request may do", () => {
  const session = (permissions?: string[]) => ({
    kind: "session", via: "cookie", scopes: ["client"], session: { id: "s", scopes: ["client"] },
    ...(permissions ? { principal: { personId: "p", profile: { id: "x", kind: "custom" }, permissions: new Set(permissions), credential: "browser" } } : {}),
  }) as unknown as Parameters<typeof may>[0];

  it("server mode: the person's permissions answer, whatever the scopes say", () => {
    expect(may(session(["usage.manage"]), "usage.manage")).toBe(true);
    expect(may(session(["usage.manage"]), "providers.manage")).toBe(false);
    expect(may(session([]), "bots.create")).toBe(false);
  });

  it("local mode: the owner and the admin may, a client may not", () => {
    expect(may({ kind: "loopback", scopes: ["admin", "client"] }, "providers.manage")).toBe(true);
    expect(may(session(), "providers.manage")).toBe(false);
    expect(may({ kind: "session", via: "cookie", scopes: ["admin", "client"], session: { id: "s", scopes: ["admin", "client"] } } as unknown as Parameters<typeof may>[0], "server.manage")).toBe(true);
  });
});
