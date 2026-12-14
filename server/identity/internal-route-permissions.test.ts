import { describe, expect, it } from "vitest";

import { PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { INTERNAL_ROUTES, internalRuleOf, type TurnRule } from "./internal-route-permissions.ts";
import type { Method } from "./route-permissions.ts";

const METHODS: readonly Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** The table the inventory settled (Q188 to Q203), route by route, under /api/internal/. */
const EXPECTED: readonly [TurnRule, readonly string[]][] = [
  ["chat", [
    "POST hook", "GET tool-result", "POST tool-result", "POST tool-timing", "POST options-card", "POST attach-file", "POST voice-note",
    "POST speech/generate", "POST images/generate", "POST images/edit", "POST videos/generate", "POST helpers/decide", "POST helpers/extract",
    "POST what-changed", "POST x/search", "POST x/user-posts", "POST x/post", "POST x/profile", "POST research/search", "POST research/endpoint",
    "POST research/call", "GET engine-limits", "GET notifications", "POST notifications/read", "POST board/add", "POST board/list", "POST board/update",
    "GET waits", "POST waits", "POST waits/cancel", "GET session-search", "GET session-read", "GET agents", "GET rooms", "GET room-targets",
    "GET threads", "POST threads", "POST threads/t-1/close", "GET assignment-status", "GET models", "GET skills", "GET team-setup-catalog",
    "GET team-library", "GET folders", "POST folders", "POST folders/move", "POST thread-title", "POST main-thread", "GET mcp-servers",
    "GET triggers", "GET trigger-events", "POST coordinate-bots", "POST retry-thread", "POST post-to-thread", "POST post-to-room",
    "POST people/message", "POST bursts", "POST check-backs", "POST connectors/mcp", "POST connectors/request", "POST connectors/find",
    "POST email/mcp", "POST data/mcp", "POST request-credential", "POST request-sign-in", "POST browser/mcp", "POST skill-burgers/run",
    "POST skill-burgers/resume", "POST mcp-http/agents", "POST mcp-http/browser",
  ]],
  ["publish.create", ["POST pages/publish", "POST pages/unpublish", "POST apps/publish", "POST share"]],
  ["bots.create", ["POST create-bot", "POST team-setup-requests"]],
  ["rooms.create", ["POST create-room", "POST manage-room"]],
  ["bots.trust", [
    "POST vm-exec", "POST computer/mcp", "GET computer/select", "POST computer/select", "POST computer/journal", "GET computer-control",
    "POST computer-asks", "POST cloud-computer/reset", "POST fill-login",
  ]],
  ["bots.manage", [
    "POST memory", "POST memory/log", "POST team-memory", "POST skills/stage", "POST skill-burgers/edit", "POST skill-burgers/undo",
    "POST profile-requests", "POST model-requests", "POST bot-deletion-requests",
  ]],
  ["connectors.manage", ["POST mcp-servers"]],
  ["server.manage", ["POST app-settings"]],
  [["routines.create", "webhooks.create"], ["POST trigger-requests"]],
  ["off", [
    "POST meetings/join", "POST meetings/status", "POST meetings/chat", "POST meetings/leave", "POST meetings/notes",
    "GET shared-computers", "POST shared-computers", "POST device/mcp", "POST phone/claim",
    "GET lent/mcp/files", "POST lent/mcp/files", "PUT lent/mcp/files", "PATCH lent/mcp/files", "DELETE lent/mcp/files",
  ]],
];

const split = (route: string) => { const [method, path] = route.split(" "); return [method as Method, `/api/internal/${path}`] as const; };

describe("the permission of each internal route", () => {
  it.each(EXPECTED.flatMap(([turn, routes]) => routes.map((route) => [route, turn] as const)))("%s asks for %s", (route, turn) => {
    expect(internalRuleOf(...split(route))?.turn).toEqual(turn);
  });

  it("has no line besides those", () => {
    const listed = new Set(EXPECTED.flatMap(([, routes]) => routes));
    const sample = (path: string) => path.replace("/api/internal/", "").replace("threads/:id/close", "threads/t-1/close").replace("mcp-http/:kind", "mcp-http/agents").replace("lent/mcp/:name", "lent/mcp/files");
    expect(INTERNAL_ROUTES.flatMap((line) => line.methods.map((method) => `${method} ${sample(line.path)}`)).filter((route) => !listed.has(route))).toEqual([]);
  });

  it("asks for every permission a body could need, on a route whose exact one its body decides", () => {
    const also = Object.fromEntries(INTERNAL_ROUTES.filter((line) => line.also).map((line) => [line.path.replace("/api/internal/", ""), [...line.also!].sort()]));
    expect(also).toEqual({
      "trigger-requests": ["routines.create", "webhooks.create"],
      "app-settings": ["bots.manage", "connectors.manage", "providers.manage", "usage.manage"],
      "mcp-servers": ["bots.trust"],
      "team-setup-requests": ["bots.manage", "bots.trust"],
      "share": ["bots.create", "bots.manage"],
      "profile-requests": ["bots.trust"],
    });
  });

  it("knows no route that is not in it, whatever the method", () => {
    for (const path of ["made-up", "threads/t-1", "threads/t-1/open", "x/made-up", "mcp-http", "mcp-http/agents/more", "hook/", "Hook", "", "escalate", "box-probe"]) {
      for (const method of METHODS) expect([method, path, internalRuleOf(method, `/api/internal/${path}`)]).toEqual([method, path, null]);
    }
    for (const route of ["GET hook", "DELETE threads", "PUT memory", "POST computer-control", "GET create-bot"]) expect([route, internalRuleOf(...split(route))]).toEqual([route, null]);
    expect(internalRuleOf("GET", "/api/bots")).toBeNull();
  });

  it("names real permissions, never an empty list, and says why a route is off", () => {
    for (const line of INTERNAL_ROUTES) {
      expect(line.path).toMatch(/^\/api\/internal\/./);
      const named: readonly (Permission | "chat" | "off")[] = [...(typeof line.turn === "string" ? [line.turn] : line.turn), ...(line.also ?? [])];
      expect(named.length, line.path).toBeGreaterThan(0);
      for (const one of named) if (one !== "chat" && one !== "off") expect(PERMISSIONS, line.path).toContain(one);
      if (line.turn === "off") expect(line.why, line.path).toBeTruthy();
    }
  });
});
