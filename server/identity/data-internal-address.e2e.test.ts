// data_load on the real server in server mode: an internal address loads only while an administrator has released that
// exact one for data (2026-12-23-06).
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const KEY = randomBytes(32).toString("hex");
let server: IdentityServer;
let files: Server;
let asked = 0;
let owner: string;
let bot: { id: string; threadId: string };
const held = mkdtempSync(join(tmpdir(), "dmz-data-internal-"));
const release = join(held, "release");

beforeAll(async () => {
  files = createServer((_request, response) => { asked++; response.end("id,name\n1,one\n2,two\n"); });
  await new Promise<void>((resolve) => files.listen(0, "127.0.0.1", resolve));
  server = await startIdentityServer({ DMZ_TEST_INTERNAL_CAPABILITY_KEY: KEY, FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Ledger" }, "data"))).body.bot as typeof bot;
}, 120_000);
afterAll(async () => { await server?.stop(); files?.close(); rmSync(held, { recursive: true, force: true }); });

const address = () => `http://127.0.0.1:${(files.address() as AddressInfo).port}`;

async function load(source = `${address()}/people.csv`): Promise<string> {
  const minted = await server.answer("POST", "/api/testing/internal-capability", undefined, { "x-dmzbot-test-capability": KEY }, { botId: bot.id, threadId: bot.threadId, kind: "data" });
  const answer = await server.answer("POST", "/api/internal/data/mcp", undefined, { authorization: `Bearer ${String(minted.body.token)}` },
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "data_load", arguments: { source } } });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return JSON.stringify(answer.body.result);
}

describe("data_load of an internal address on a server", () => {
  it("is closed until released for data, and closed again once it is taken away", async () => {
    expect(await load()).toContain("administrator can release that exact address");
    expect((await server.answer("POST", "/api/agent-addresses", owner, {}, { use: "browser", address: address() })).status).toBe(200);
    expect(await load()).toContain("public addresses only");
    expect(asked).toBe(0);

    expect((await server.answer("POST", "/api/agent-addresses", owner, {}, { use: "data", address: address() })).status).toBe(200);
    expect(await load()).toContain("people");
    expect(asked).toBe(1);

    expect((await server.answer("DELETE", "/api/agent-addresses", owner, {}, { use: "data", address: address() })).status).toBe(200);
    expect(await load()).toContain("public addresses only");
    expect(asked).toBe(1);
  }, 120_000);

  it("obeys the agents' internet access, and a released address needs no line in its list", async () => {
    const network = (mode: "free" | "allowlist", destinations: string[]) => server.answer("PUT", "/api/agent-network", owner, {}, { mode, destinations });
    expect((await server.answer("POST", "/api/agent-addresses", owner, {}, { use: "data", address: address() })).status).toBe(200);
    expect((await network("allowlist", ["example.com"])).status).toBe(200);
    expect(await load()).toContain("people");
    expect(await load("http://example.net/people.csv")).toContain("outside the agents' allowed internet destinations");
    expect(await load("s3://bucket/people.csv")).toContain("https://");
    expect((await network("free", [])).status).toBe(200);
    expect(await load()).toContain("people");
    const reached = await server.answer("GET", "/api/agent-network/destinations", owner);
    expect(JSON.stringify(reached.body)).toContain(`"port":${(files.address() as AddressInfo).port}`);
    expect(JSON.stringify(reached.body)).not.toContain("people.csv");
  }, 120_000);

  it("leaves a line in the routine's log and tells its author, once, when nobody is watching", async () => {
    // Released by the case above; this one needs it closed, alone or after it.
    await server.answer("DELETE", "/api/agent-addresses", owner, {}, { use: "data", address: address() });
    const made = await server.answer("POST", "/api/routines", owner, {}, {
      name: "morning orders", prompt: "Load the morning orders.", botId: bot.id, enabled: true,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const routine = (made.body.routine as { id: string }).id;
    expect((await server.answer("POST", `/api/routines/${routine}/run`, owner)).status).toBe(201);
    // The running turn's own data tools, as its engine got them.
    const tools = await vi.waitFor(() => {
      const dump = JSON.parse(readFileSync(server.dumpPath, "utf8")) as { prompt: unknown; mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } };
      expect(JSON.stringify(dump.prompt)).toContain("Load the morning orders.");
      return dump.mcpConfig.mcpServers.data!.env;
    }, { timeout: 60_000, interval: 100 });
    for (const id of [1, 2]) {
      const answer = await fetch(`${tools.DMZ_HARNESS_URL}/api/internal/data/mcp`, { method: "POST", headers: { authorization: `Bearer ${tools.DMZ_MCP_TOKEN_DATA}`, "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "data_load", arguments: { source: `${address()}/people.csv` } } }) });
      expect(await answer.text()).toContain("public addresses only");
    }
    writeFileSync(release, "");

    const log = join(dirname(server.dumpPath), "automation-log.json");
    await vi.waitFor(() => {
      expect(existsSync(log)).toBe(true);
      const { events } = JSON.parse(readFileSync(log, "utf8")) as { events: unknown[] };
      expect(events).toContainEqual(expect.objectContaining({ type: "gate-refused", subject: { kind: "routine", id: routine }, reason: "internal-address", tool: "data_load", needsAttention: true }));
    }, { timeout: 30_000, interval: 200 });
    await vi.waitFor(async () => {
      const inbox = JSON.stringify((await server.answer("GET", "/api/inbox", owner)).body);
      expect(inbox.match(/an internal address that isn/g)).toHaveLength(1);
    }, { timeout: 30_000, interval: 200 });
  }, 120_000);
});
