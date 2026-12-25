// data_load on the real server in server mode: an internal address loads only while an administrator has released that
// exact one for data (2026-12-23-06).
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const KEY = randomBytes(32).toString("hex");
let server: IdentityServer;
let files: Server;
let asked = 0;
let owner: string;
let bot: { id: string; threadId: string };

beforeAll(async () => {
  files = createServer((_request, response) => { asked++; response.end("id,name\n1,one\n2,two\n"); });
  await new Promise<void>((resolve) => files.listen(0, "127.0.0.1", resolve));
  server = await startIdentityServer({ DMZ_TEST_INTERNAL_CAPABILITY_KEY: KEY });
  owner = server.ownerCookie();
  bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Ledger" })).body.bot as typeof bot;
}, 120_000);
afterAll(async () => { await server?.stop(); files?.close(); });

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
});
