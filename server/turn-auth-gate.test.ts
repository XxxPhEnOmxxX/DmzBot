// Security (2026-12-14-26): a turn's auth never leaves the gate for a route outside /api/internal/, even should the
// route table and its judge say yes. Both are stood in for here by ones that admit everything.
import type { IncomingMessage } from "node:http";
import { describe, expect, it, vi } from "vitest";

import { resolveRequestAuth } from "./request-auth.ts";

vi.mock("./identity/route-gate.ts", () => ({
  findRoute: () => ({ rule: "turn" }),
  judgeRoute: () => ({ allow: true }),
}));

vi.stubEnv("DMZ_MODE", "server");

const ask = (path: string) => resolveRequestAuth(
  { method: "POST", headers: { authorization: "Bearer turn" }, socket: { remoteAddress: "127.0.0.1", remoteFamily: "IPv4" } } as unknown as IncomingMessage,
  { identity: {} as never, sessions: {} as never, cookieName: "c", streamPath: "/api/events", url: new URL(path, "http://127.0.0.1"), turnBearer: () => true },
);

describe("the gate and a turn's auth", () => {
  it("refuses it outside the internal routes", () => {
    for (const path of ["/api/config", "/api/internal", "/api/internalx/hook"]) expect(ask(path), path).toMatchObject({ auth: null, status: 403 });
  });

  it("answers it inside them", () => {
    expect(ask("/api/internal/hook").auth).not.toBeNull();
  });
});
