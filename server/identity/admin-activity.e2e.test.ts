// The admin activity log on a server: read by who holds audit.view and nobody else, and what it records names who did it
// and never carries a secret.
import { request } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const SECRET = "sk-ant-api03-activity-fixture-secret-0123456789abcdef";
const MCP_SECRET = "mcp-activity-fixture-secret-value";
const ARG_SECRET = "acme_live_9f8e7d6c5b4a3f2e1d0c";
let server: IdentityServer;
let owner: string, member: string, manager: string, auditor: string;

const read = (who: string, path: string) => server.answer("GET", path, who);
const entries = async () => (await read(auditor, "/api/admin-activity?what=all")).body.entries as { type: string; who?: string; action?: string; after?: unknown }[];
const PATHS = ["/api/admin-activity", "/api/admin-activity.csv", "/api/decisions", "/api/decisions.csv"];
/** The CSV is not JSON, so it is read as text, sent as `answer` sends it. */
const csv = () => new Promise<string>((resolve, reject) => {
  const base = /dmzbot server on (http:\/\/127\.0\.0\.1:\d+)/u.exec(server.output())![1]!;
  const req = request(new URL("/api/admin-activity.csv?what=all", base), { headers: {
    host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", cookie: auditor,
  } }, (res) => {
    let text = "";
    res.on("data", (chunk) => (text += chunk));
    res.on("end", () => (res.statusCode === 200 ? resolve(text) : reject(new Error(`${res.statusCode} ${text}`))));
  });
  req.on("error", reject);
  req.end();
});

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  member = server.cookieFor([]);
  manager = server.cookieFor(["bots.manage", "server.manage"]);
  auditor = server.cookieFor(["audit.view"]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("the admin activity log", () => {
  it("is read with audit.view alone, in every form", async () => {
    for (const path of PATHS) {
      for (const who of [member, manager]) expect([path, (await read(who, path)).status]).toEqual([path, 403]);
      for (const who of [auditor, owner]) expect([path, (await read(who, path)).status]).toEqual([path, 200]);
    }
  });

  it("records settings and MCP servers with who changed them, never a secret", async () => {
    expect((await server.answer("PUT", "/api/config", owner, {}, { anthropic: { key: SECRET } })).status).toBe(200);
    const mcp = await server.answer("POST", "/api/mcp/servers", owner, {}, { name: "fixture", command: process.execPath, args: ["--version", "--api-key", ARG_SECRET], env: { FIXTURE_TOKEN: MCP_SECRET } });
    expect(mcp.status, JSON.stringify(mcp.body)).toBe(201);
    await expect.poll(async () => (await entries()).map((entry) => entry.action), { timeout: 10_000 }).toEqual(expect.arrayContaining(["engine.update", "mcp.update"]));
    const rows = (await entries()).filter((entry) => entry.action === "engine.update" || entry.action === "mcp.update");
    // Who is the label of the session that made the change.
    for (const row of rows) expect(row.who).toBe("Owner");
    const exported = await csv();
    expect(exported).toContain("mcp.update");
    const written = JSON.stringify(rows);
    expect(written).toContain("--api-key");
    expect(written).toContain("FIXTURE_TOKEN");
    for (const secret of [SECRET, MCP_SECRET, ARG_SECRET]) {
      expect(written).not.toContain(secret);
      expect(exported).not.toContain(secret);
    }
  }, 60_000);
});
