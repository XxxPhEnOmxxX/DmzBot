// Testing a personal server from the MCP servers screen, on a server: the check uses the asking person's own sign-in or
// key, and only theirs (2026-12-17-21, PR 2).
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";

import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createMcpServerRoutes, type McpServerRouteDeps } from "./mcp-servers.ts";
import { dispatchRoutes } from "./table.ts";

const signedIn = (id: string): RequestAuth => ({ kind: "session", via: "cookie", scopes: ["admin", "client"], session: {
  id: `s-${id}`, tokenHash: "0".repeat(64), label: id, scopes: ["admin", "client"], createdAt: 1, lastSeenAt: 1, expiresAt: 9_000_000_000_000,
  email: `${id}@acme.test`, userId: id, identityPerson: true,
} });

async function testAs(auth: RequestAuth) {
  const asked: string[] = [];
  let used: unknown = "not asked";
  const route = createMcpServerRoutes({
    config: { test: async (_name: string, options: { person(url: string): unknown }) => {
      used = options.person("https://notes.example/mcp");
      return { status: 200, body: { ok: false, error: "stub" } };
    } },
    teamConnections: { people: { connection: (person: string) => { asked.push(person); return { key: person }; } } },
  } as unknown as McpServerRouteDeps);
  const res = { once: () => res, off: () => res, writableEnded: true } as unknown as ServerResponse;
  await dispatchRoutes([route], {
    req: { headers: {} } as IncomingMessage, res, url: new URL("http://localhost/api/mcp/servers/notes/test"), path: "/api/mcp/servers/notes/test", method: "POST",
    auth, json: () => {}, readBody: async () => ({}),
  });
  return { asked, used };
}

describe("testing a personal server on a server", () => {
  it("uses the asking person's own connection", async () => {
    expect(await testAs(signedIn("id-ada"))).toEqual({ asked: [personKeyOf("id-ada")], used: { key: personKeyOf("id-ada") } });
  });

  it("uses nobody's for the machine itself", async () => {
    expect(await testAs({ kind: "loopback", scopes: ["admin", "client"] })).toEqual({ asked: [], used: null });
  });
});
