import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  BROWSER_SIGN_IN,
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
import { desktopMainMover } from "./move-back.ts";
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

describe("resolveRequestAuth: this machine, with no session", () => {
  const sessions = shell;
  const cookieName = "dmz_session_8799_env";
  const resolve = (headers: Record<string, string>, path = "/api/bots", method = "GET") =>
    resolveRequestAuth(request(headers, method), { sessions: shell, cookieName, streamPath: "/api/events", url: new URL(path, "http://x") });

  it("keeps the loopback owner path exactly as before", () => {
    expect(resolve({ host: "127.0.0.1:8799" }).auth).toEqual({ kind: "loopback", scopes: ["admin", "client"] });
    expect(resolve({ host: "127.0.0.1:8799", origin: "http://localhost:8799" }).auth?.kind).toBe("loopback");
    const foreignHost = resolve({ host: "100.64.0.9:8799" });
    expect(foreignHost.auth).toBeNull();
    expect(foreignHost.status).toBe(403);
    expect(foreignHost.error).toMatch(/loopback host required.*pair this device/);
    const foreignOrigin = resolve({ host: "127.0.0.1:8799", origin: "https://evil.example" });
    expect(foreignOrigin.status).toBe(403);
    expect(foreignOrigin.error).toBe("forbidden: cross-origin request");
  });

  it("requires the packaged desktop capability for public loopback mutations", () => {
    const options = (path: string) => ({
      sessions,
      cookieName,
      streamPath: "/api/events",
      url: new URL(path, "http://x"),
      loopbackMutationToken: "owner-token-123",
    });
    const denied = resolveRequestAuth(
      request({ host: "127.0.0.1:8799" }, "PATCH"),
      options("/api/bots/bot-1"),
    );
    expect(denied.auth).toBeNull();
    expect(denied.status).toBe(403);
    expect(denied.error).toMatch(/desktop app or a paired device/);

    const desktop = resolveRequestAuth(
      request({
        host: "127.0.0.1:8799",
        "x-dmzbot-desktop-owner": "owner-token-123",
      }, "POST"),
      options("/api/routines"),
    );
    expect(desktop.auth?.kind).toBe("loopback");

    expect(resolveRequestAuth(
      request({ host: "127.0.0.1:8799" }, "GET"),
      options("/api/bots"),
    ).auth?.kind).toBe("loopback");
    const connectorRefresh = resolveRequestAuth(
      request({ host: "127.0.0.1:8799" }, "GET"),
      options("/api/bots/bot-1/connector-cards/card-1/status?threadId=thread-1"),
    );
    expect(connectorRefresh.auth).toBeNull();
    expect(connectorRefresh.status).toBe(403);
    for (const path of ["/api/desktop-viewer/vps/bot-1", "/api/desktop-viewer/local/shared/websockify", "/api/webhooks/hook-1/address",
      "/api/local-computer", "/api/bots/bot-1/local-computer",
      "/api/bots/bot-1/browser/stream", "/api/bots/bot-1/browser/desktop", "/api/mcp/servers"]) {
      expect(resolveRequestAuth(request({ host: "127.0.0.1:8799" }, "GET"), options(path)).status, path).toBe(403);
      expect(resolveRequestAuth(request({ host: "127.0.0.1:8799", "x-dmzbot-desktop-owner": "owner-token-123" }, "GET"), options(path)).auth?.kind, path)
        .toBe("loopback");
    }
    for (const path of ["/api/webhooks", "/api/local-computer/instances", "/api/bots/bot-1/local-computer/screenshot",
      "/api/bots/bot-1/mcp-servers", "/api/mcp/servers/linear/sign-in/00000000-0000-0000-0000-000000000000"]) {
      expect(resolveRequestAuth(request({ host: "127.0.0.1:8799" }, "GET"), options(path)).auth?.kind, path).toBe("loopback");
    }
    expect(resolveRequestAuth(
      request({ host: "127.0.0.1:8799" }, "POST"),
      options("/api/internal/coordinate-bots"),
    ).auth?.kind).toBe("loopback");
  });

  it.each(["/api/updates/engines", "/api/updates/clis"])("lets only the desktop's own page or main process read or press %s over loopback", (path) => {
    const options = { sessions, cookieName, streamPath: "/api/events", url: new URL(path, "http://x"), loopbackMutationToken: "owner-token-123" };
    const owner = { "x-dmzbot-desktop-owner": "owner-token-123" };
    for (const method of ["GET", "POST"]) {
      const program = resolveRequestAuth(request({ host: "127.0.0.1:8799" }, method), options);
      expect(program.auth, `${method} from a local program`).toBeNull();
      expect(program.status).toBe(403);
      const crossSite = resolveRequestAuth(request({ host: "127.0.0.1:8799", origin: "http://127.0.0.1:9000", "sec-fetch-site": "cross-site", ...owner }, method), options);
      expect(crossSite.auth, `${method} from another page`).toBeNull();
      expect(resolveRequestAuth(request({ host: "127.0.0.1:8799", ...owner }, method), options).auth?.kind, `${method} from the desktop`).toBe("loopback");
    }
  });

  it("lets only the desktop's own page or main process take or let go of the restart hold over loopback", () => {
    const options = { sessions, cookieName, streamPath: "/api/events", url: new URL("/api/updates/hold", "http://x"), loopbackMutationToken: "owner-token-123" };
    const owner = { "x-dmzbot-desktop-owner": "owner-token-123" };
    for (const method of ["POST", "DELETE"]) {
      const program = resolveRequestAuth(request({ host: "127.0.0.1:8799" }, method), options);
      expect(program.auth, `${method} from a local program`).toBeNull();
      expect(program.status).toBe(403);
      expect(resolveRequestAuth(request({ host: "127.0.0.1:8799", ...owner }, method), options).auth?.kind, `${method} from the desktop`).toBe("loopback");
    }
  });

  it("never grants loopback trust to a request that came through a proxy, whatever Host it carries", () => {
    expect(isProxied(request({ host: "localhost", "x-forwarded-for": "203.0.113.9" }))).toBe(true);
    expect(isProxied(request({ host: "localhost", "x-forwarded-proto": "https" }))).toBe(true);
    for (const name of ["x-real-ip", "cf-connecting-ip", "true-client-ip", "x-client-ip"]) {
      expect(isProxied(request({ host: "localhost", [name]: "203.0.113.9" }))).toBe(true);
      expect(resolve({ host: "localhost", [name]: "203.0.113.9" }).auth).toBeNull();
    }
    expect(isProxied(request({ host: "localhost" }))).toBe(false);
    const viaProxy = resolve({ host: "localhost", "x-forwarded-for": "203.0.113.9" });
    expect(viaProxy.auth).toBeNull();
    expect(viaProxy.status).toBe(403);
    expect(viaProxy.error).toMatch(/came through a proxy.*pair this device/);
    const rewritten = resolve({ host: "127.0.0.1:8799", "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.9" });
    expect(rewritten.auth).toBeNull();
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


describe("a listener on the local network (dmzbot serve --lan)", () => {
  // SAFETY: only headers, method and the socket peer are read
  const fromPeer = (remoteAddress: string, headers: Record<string, string>) => ({ headers, method: "GET", socket: { remoteAddress } }) as unknown as IncomingMessage;
  const gate = () => ({ sessions: shell, cookieName: "dmz_session_test", streamPath: "/api/events", url: new URL("/api/bots", "http://x") });

  it("never makes another machine the owner, whatever Host it writes", () => {
    for (const peer of ["192.168.1.50", "::ffff:192.168.1.50", "100.101.102.103", "fd12::5"]) {
      const spoofed = resolveRequestAuth(fromPeer(peer, { host: "127.0.0.1:8799" }), gate());
      expect([peer, spoofed.auth]).toEqual([peer, null]);
      expect(isProxied(fromPeer(peer, { host: "localhost" }))).toBe(true);
    }
    for (const peer of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      expect(resolveRequestAuth(fromPeer(peer, { host: "127.0.0.1:8799" }), gate()).auth?.kind, peer).toBe("loopback");
    }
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

  it("never grants loopback trust over the socket, even with a loopback Host and no forwarded headers; a session works", () => {
    const { db, close } = temporaryIdentity();
    try {
      const gate = { sessions: shell, cookieName: "dmz_session_test", streamPath: "/api/events", url: new URL("/api/bots", "http://x") };
      const denied = resolveRequestAuth(overSocket({ host: "127.0.0.1:8799" }), gate);
      expect(denied.auth).toBeNull();
      expect(denied.status).toBe(403);
      expect(denied.error).toMatch(/through a proxy/);
      const { token } = createSession(db, { person: activePerson(db, "boss@example.test", "owner"), deviceId: null, verified: true });
      const admitted = resolveRequestAuth(overSocket({ host: "c-1.dmzbot.example", cookie: `${IDENTITY_SESSION_COOKIE}=${token}` }), { ...gate, identity: createIdentityGate(db) });
      expect(admitted.auth?.kind).toBe("session");
    } finally {
      close();
    }
  });
});

describe("loopback trust: owner on one person's machine, service on a shared workspace", () => {
  const sessions = shell;
  const cookieName = "dmz_session_8799_env";
  const local = { host: "127.0.0.1:8799" };
  const check = (method: string, path: string, options: { trust?: "owner" | "service"; headers?: Record<string, string>; desktopToken?: string } = {}) =>
    resolveRequestAuth(request({ ...local, ...options.headers }, method), {
      sessions, cookieName, streamPath: "/api/events", url: new URL(path, "http://x"),
      ...(options.trust ? { loopbackTrust: options.trust } : {}),
      ...(options.desktopToken !== undefined ? { loopbackMutationToken: options.desktopToken } : {}),
    });

  // Every call the deployed cloud Slack worker makes (dmzbot-cloud server/slack-worker.ts, every released version): none may break.
  const SERVICE_CALLS: Array<[string, string]> = [
    ["GET", "/api/health"],
    ["GET", "/api/bots?messages=0"],
    ["GET", "/api/threads/thread-1/messages?limit=0"],
    ["GET", "/api/threads/thread-1/messages?limit=200&before=m-1"],
    ["GET", "/api/attachments/0b3c9f2e-1a2b-4c5d-8e9f-0a1b2c3d4e5f.png"],
    ["POST", "/api/bots/bot-1/tasks"],
    ["POST", "/api/bots/bot-1/messages/guarded"],
    ["GET", "/api/bots/bot-1/requests/job_0123456789abcdef?threadId=thread-1"],
    ["POST", "/api/bots/bot-1/requests/job_0123456789abcdef/interrupt"],
    ["DELETE", "/api/bots/bot-1/queue/queue-1"],
    ["POST", "/api/threads/thread-1/respond"],
    ["GET", "/api/auth/session"],
    ["POST", "/api/internal/coordinate-bots"],
    ["GET", "/api/internal/agents"],
    ["POST", "/api/internal/hook"],
    ["POST", "/api/testing/internal-capability"],
  ];
  const ADMIN_CALLS: Array<[string, string]> = [
    ["PUT", "/api/config"], ["PATCH", "/api/config"], ["GET", "/api/config"],
    ["POST", "/api/webhooks"], ["GET", "/api/webhooks"],
    ["GET", "/api/auth/sessions"], ["DELETE", "/api/auth/sessions/sess-admin"], ["POST", "/api/auth/pairing"],
    ["POST", "/api/bots"], ["PATCH", "/api/bots/bot-1"], ["DELETE", "/api/bots/bot-1"],
    ["POST", "/api/instances"], ["GET", "/api/instances"], ["POST", "/api/mcp-servers"],
    ["POST", "/api/keys/test"], ["GET", "/api/usage"], ["GET", "/api/decisions"], ["GET", "/api/decisions.csv"],
    ["POST", "/api/fleet/workspaces"], ["POST", "/api/settings/custom-domain"], ["POST", "/api/workspace-backup/export"],
    ["POST", "/api/bots/bot-1/messages"], ["POST", "/api/bots/bot-1/respond"], ["POST", "/api/bots/bot-1/always-allow"],
    ["POST", "/api/threads/thread-1/undo"], ["POST", "/api/groups/room-1/messages"], ["POST", "/api/routines"], ["GET", "/api/events"],
  ];

  it("keeps the owner exactly as before when no trust is given or trust is owner", () => {
    for (const trust of [undefined, "owner"] as const) {
      for (const [method, path] of [...SERVICE_CALLS, ...ADMIN_CALLS]) {
        expect(check(method, path, { trust }).auth, `${method} ${path}`).toEqual({ kind: "loopback", scopes: ["admin", "client"] });
      }
    }
  });

  it("lets a service reach only its routes, as a client without admin", () => {
    for (const [method, path] of SERVICE_CALLS) {
      expect(check(method, path, { trust: "service" }).auth, `${method} ${path}`).toEqual({ kind: "loopback", scopes: ["client"], trust: "service" });
    }
    for (const [method, path] of ADMIN_CALLS) {
      const denied = check(method, path, { trust: "service" });
      expect(denied.auth, `${method} ${path}`).toBeNull();
      expect(denied.status).toBe(403);
      expect(denied.error).toMatch(/shared server.*sign in/);
    }
  });

  it("lets a local check count the engines that can start a bot, as update.sh does, but no caller through a proxy", () => {
    expect(check("GET", "/api/health/engines", { trust: "service" }).auth).toEqual({ kind: "loopback", scopes: ["client"], trust: "service" });
    expect(check("POST", "/api/health/engines", { trust: "service" }).auth).toBeNull();
    expect(check("GET", "/api/health/engines", { trust: "service", headers: { "x-forwarded-for": "203.0.113.9" } }).auth).toBeNull();
  });

  it("ignores service trust while the desktop capability is in force", () => {
    expect(check("PUT", "/api/config", { trust: "service", desktopToken: "owner-token", headers: { "x-dmzbot-desktop-owner": "owner-token" } }).auth)
      .toEqual({ kind: "loopback", scopes: ["admin", "client"], desktopMain: true, desktopViewer: true });
  });

  it("marks the desktop app's own main process apart from its pages, a paired phone and any other program here", () => {
    const desktop = { desktopToken: "owner-token" };
    const main = check("PUT", "/api/cloud-send/kind", { ...desktop, headers: { "x-dmzbot-desktop-owner": "owner-token", "sec-fetch-mode": "cors" } }).auth;
    expect(main).toEqual({ kind: "loopback", scopes: ["admin", "client"], desktopMain: true, desktopViewer: true });
    const page = check("PUT", "/api/cloud-send/kind", { ...desktop, headers: { "x-dmzbot-desktop-owner": "owner-token", origin: "http://127.0.0.1:8799", "sec-fetch-site": "same-origin", "sec-fetch-dest": "empty" } }).auth;
    expect(page).toEqual({ kind: "loopback", scopes: ["admin", "client"], desktopViewer: true });
    expect(check("GET", "/api/cloud-send", desktop).auth, "a program here without the capability").toEqual({ kind: "loopback", scopes: ["admin", "client"] });
    expect(check("PUT", "/api/cloud-send/kind", desktop).auth, "and it may not write").toBeNull();
    expect(check("GET", "/api/cloud-send", { headers: { "x-dmzbot-desktop-owner": "owner-token" } }).auth, "no desktop on this server").toEqual({ kind: "loopback", scopes: ["admin", "client"] });
    const place = { desktopManaged: true, managed: false };
    expect(desktopMainMover(main!, place)).toBe(true);
    expect([desktopMainMover(page!, place), desktopMainMover(main!, { desktopManaged: false, managed: false }), desktopMainMover(main!, { desktopManaged: true, managed: true })]).toEqual([false, false, false]);
    expect(desktopMainMover({ ...main!, companionDevice: "phone-1" } as never, place), "a paired phone never is").toBe(false);
    expect(desktopMainMover({ kind: "loopback", scopes: ["client"], trust: "service", desktopMain: true } as never, place), "nor a shared workspace's program").toBe(false);
  });

  it("defaults to owner, and lets the operator choose", () => {
    const pick = (env: NodeJS.ProcessEnv, flags: { desktopManaged?: boolean } = {}) =>
      resolveLoopbackTrust({ env, desktopManaged: false, ...flags });
    expect(pick({})).toEqual({ trust: "owner", reason: "self-hosted default", localBrowsers: false });
    expect(pick({ DMZ_LOOPBACK_TRUST: "service" })).toEqual({ trust: "service", reason: "DMZ_LOOPBACK_TRUST", localBrowsers: false });
    expect(pick({ DMZ_LOOPBACK_TRUST: " Service " }).trust).toBe("service");
    expect(pick({ DMZ_LOOPBACK_TRUST: "owner" }).trust).toBe("owner");
    const typo = pick({ DMZ_LOOPBACK_TRUST: "own3r\n" });
    expect(typo.trust).toBe("service");
    expect(typo.warning).toMatch(/not owner or service/);
    expect(typo.warning).not.toContain("\n");
    expect(pick({ DMZ_LOOPBACK_TRUST: "" }).trust).toBe("owner");
    const desktop = pick({ DMZ_LOOPBACK_TRUST: "service" }, { desktopManaged: true });
    expect(desktop.trust).toBe("owner");
    expect(desktop.warning).toMatch(/ignored in the desktop app/);
  });

  it("lets only the CLI that started the server, holding its secret, mint a pairing code under service trust", () => {
    const secret = "c".repeat(43);
    const as = (method: string, path: string, header?: string, token: string | null = secret) =>
      resolveRequestAuth(request({ ...local, ...(header ? { "x-dmzbot-cli-owner": header } : {}) }, method), {
        sessions, cookieName, streamPath: "/api/events", url: new URL(path, "http://x"), loopbackTrust: "service", cliOwnerToken: token ?? undefined,
      });
    expect(as("POST", "/api/auth/pairing", secret).auth).toEqual({ kind: "loopback", scopes: ["admin", "client"] });
    expect(as("GET", "/api/auth/pairing", secret).auth?.kind).toBe("loopback");
    for (const [method, path] of [["PUT", "/api/config"], ["GET", "/api/auth/sessions"], ["DELETE", "/api/auth/pairing"], ["POST", "/api/bots"]] as const) {
      expect(as(method, path, secret).auth, `${method} ${path}`).toBeNull();
    }
    expect(as("POST", "/api/auth/pairing").auth).toBeNull();
    expect(as("POST", "/api/auth/pairing", "d".repeat(43)).auth).toBeNull();
    expect(as("POST", "/api/auth/pairing", "", null).auth).toBeNull();
    expect(as("POST", "/api/auth/pairing", secret, null).auth).toBeNull();
  });
});

describe("a browser on this machine is not the owner", () => {
  const sessions = shell;
  const cookieName = "dmz_session_8799_env";
  // What Chrome sends: Sec-Fetch-* on every request to a loopback address, Origin on every WebSocket handshake.
  const page = { host: "127.0.0.1:8799", "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "empty" };
  const navigation = { host: "127.0.0.1:8799", "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", "sec-fetch-user": "?1" };
  const socket = { host: "127.0.0.1:8799", origin: "http://localhost:3000", upgrade: "websocket", connection: "Upgrade" };
  const ownUi = { host: "127.0.0.1:8799", origin: "http://127.0.0.1:8799", "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
  const check = (headers: Record<string, string>, path = "/api/bots", method = "GET", options: { desktopToken?: string; trust?: "owner" | "service"; localBrowsers?: boolean } = {}) =>
    resolveRequestAuth(request(headers, method), {
      sessions, cookieName, streamPath: "/api/events", url: new URL(path, "http://x"),
      ...(options.desktopToken !== undefined ? { loopbackMutationToken: options.desktopToken } : {}),
      ...(options.trust ? { loopbackTrust: options.trust } : {}),
      ...(options.localBrowsers ? { trustLocalBrowser: true } : {}),
    });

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

  it("refuses a self-hosted server's browser on loopback, reads included, and says how to sign in", () => {
    for (const headers of [page, navigation, socket, ownUi]) {
      for (const [method, path] of [["GET", "/api/bots"], ["GET", "/api/config"], ["GET", "/api/auth/session"], ["POST", "/api/auth/pairing"], ["GET", "/api/desktop-viewer/local/shared/websockify"]]) {
        const refused = check(headers, path, method);
        expect(refused.auth, `${method} ${path}`).toBeNull();
        expect(refused.status).toBe(401);
        expect(refused.error).toBe(BROWSER_SIGN_IN);
        expect(refused.errorKey).toBe("serverError.auth.browserNotSignedIn");
      }
    }
    expect(check({ host: "127.0.0.1:8799" }).auth).toEqual({ kind: "loopback", scopes: ["admin", "client"] });
  });

  it("refuses it under service trust too, where it would otherwise get the service routes", () => {
    expect(check(page, "/api/health", "GET", { trust: "service" }).auth).toBeNull();
    expect(check({ host: "127.0.0.1:8799" }, "/api/health", "GET", { trust: "service" }).auth?.kind).toBe("loopback");
  });

  it("lets the desktop app's own window in with its owner header, on http and WebSocket alike", () => {
    const desktop = { desktopToken: "owner-token-123" };
    const owner = { "x-dmzbot-desktop-owner": "owner-token-123" };
    expect(check({ ...ownUi, ...owner }, "/api/bots", "GET", desktop).auth?.kind).toBe("loopback");
    expect(check({ ...ownUi, ...owner }, "/api/bots/bot-1", "PATCH", desktop).auth?.kind).toBe("loopback");
    expect(check({ ...socket, origin: "http://127.0.0.1:8799", ...owner }, "/api/desktop-viewer/local/shared/websockify", "GET", desktop).auth?.kind).toBe("loopback");
    for (const headers of [ownUi, page, socket, { ...ownUi, "x-dmzbot-desktop-owner": "owner-token-999" }]) {
      expect(check(headers, "/api/bots", "GET", desktop).status, JSON.stringify(headers)).toBe(401);
    }
    // Before the desktop app has sent its capability, nothing a browser sends matches.
    expect(check({ ...ownUi, "x-dmzbot-desktop-owner": "" }, "/api/bots", "GET", { desktopToken: "" }).auth).toBeNull();
    // The app's main process sends no Sec-Fetch-*.
    expect(check({ host: "127.0.0.1:8799" }, "/api/bots", "GET", desktop).auth?.kind).toBe("loopback");
  });

  it("does not lend the owner header to another page in the desktop window's session", () => {
    const desktop = { desktopToken: "owner-token-123" };
    const owner = { "x-dmzbot-desktop-owner": "owner-token-123" };
    const savedServer = { host: "127.0.0.1:8799", origin: "http://localhost:8080", "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "empty" };
    const otherPort = { ...savedServer, origin: "http://127.0.0.1:3000", "sec-fetch-site": "same-site" };
    const { origin: _origin, ...imageTag } = { ...savedServer, "sec-fetch-dest": "image" };
    for (const headers of [savedServer, otherPort, imageTag, { ...socket, ...owner }]) {
      for (const [method, path] of [["POST", "/api/routines"], ["PATCH", "/api/bots/bot-1"], ["PUT", "/api/config"], ["GET", "/api/bots"]]) {
        const refused = check({ ...headers, ...owner }, path, method, desktop);
        expect(refused.auth, `${method} ${path} ${JSON.stringify(headers)}`).toBeNull();
        expect(refused.status).toBe(401);
      }
    }
    expect(check({ ...navigation, ...owner }, "/api/bots", "GET", desktop).auth?.kind).toBe("loopback");
    expect(check({ ...ownUi, ...owner }, "/api/config", "PUT", desktop).auth?.kind).toBe("loopback");
  });

  it("trusts local browsers only on a development server that asked for it", () => {
    expect(check(page, "/api/bots", "GET", { localBrowsers: true }).auth).toEqual({ kind: "loopback", scopes: ["admin", "client"], desktopViewer: true });
    // The desktop owner header is still required for desktop mutations.
    expect(check(page, "/api/bots/bot-1", "PATCH", { localBrowsers: true, desktopToken: "owner-token-123" }).status).toBe(403);
    const pick = (env: NodeJS.ProcessEnv, flags: { fromSource?: boolean; desktopManaged?: boolean } = {}) =>
      resolveLoopbackTrust({ env, desktopManaged: false, ...flags });
    const dev = { DMZ_DEV_TRUST_LOCAL_BROWSER: "1" };
    expect(pick(dev, { fromSource: true })).toMatchObject({ trust: "owner", localBrowsers: true, warning: expect.stringMatching(/development only/) });
    expect(pick(dev, { fromSource: false })).toMatchObject({ localBrowsers: false, warning: expect.stringMatching(/ignored/) });
    expect(pick(dev, { fromSource: true, desktopManaged: true })).toMatchObject({ localBrowsers: false, warning: expect.stringMatching(/ignored/) });
    expect(pick({ ...dev, DMZ_LOOPBACK_TRUST: "service" }, { fromSource: true }).localBrowsers).toBe(false);
    expect(pick({ DMZ_DEV_TRUST_LOCAL_BROWSER: "true" }, { fromSource: true })).toEqual({ trust: "owner", reason: "self-hosted default", localBrowsers: false });
  });
});

describe("server mode: this machine is never the owner", () => {
  const pick = (env: NodeJS.ProcessEnv, flags: { desktopManaged?: boolean; fromSource?: boolean } = {}) =>
    resolveLoopbackTrust({ env, desktopManaged: false, ...flags });

  it("gives loopback no trust at all, whatever else would have made it the owner or a service", () => {
    for (const flags of [{}, { desktopManaged: true }, { fromSource: true }]) {
      const trust = pick({ DMZ_MODE: "server", DMZ_DEV_TRUST_LOCAL_BROWSER: "1" }, flags);
      expect(trust.trust).toBe("none");
      expect(trust.localBrowsers).toBe(false);
    }
    expect(pick({ DMZ_MODE: "server", DMZ_LOOPBACK_TRUST: "owner" }).trust).toBe("none");
    expect(pick({ DMZ_MODE: "server", DMZ_LOOPBACK_TRUST: "service" }).trust).toBe("none");
  });

  it("changes nothing without DMZ_MODE", () => {
    expect(pick({})).toMatchObject({ trust: "owner", reason: "self-hosted default" });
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
