// The released internal addresses on the real server in server mode (ADR 0012, 5.5): only who holds agents.network
// changes them, every change is a line of the Audit log, and nothing that is never released can be saved.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROOM_FEED_SINCE_FILE } from "../room-feed-since.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let folder: string;
let owner: string, keeper: string, manager: string;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-addresses-"));
  server = await startIdentityServer({});
  owner = server.ownerCookie();
  keeper = server.cookieFor(["agents.network"]);
  manager = server.cookieFor(["connectors.manage", "server.manage", "audit.view"]);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

const list = async (cookie: string) => (await server.answer("GET", "/api/agent-addresses", cookie)).body.entries as { use: string; address: string; addresses: string[] }[];
const audit = async () => ((await server.answer("GET", "/api/identity/audit?type=agents", owner)).body.events ?? []) as { event: string; details: Record<string, string> }[];

describe("the released internal addresses of a server", () => {
  it("start empty, and are for who holds agents.network alone", async () => {
    expect(await list(keeper)).toEqual([]);
    for (const method of ["GET", "POST", "PUT", "DELETE"]) {
      const answer = await server.answer(method, "/api/agent-addresses", manager, {}, { use: "browser", address: "http://127.0.0.1:4999", previous: "http://127.0.0.1:4998" });
      expect(answer.status, method).toBe(403);
    }
    expect(await list(keeper)).toEqual([]);
  });

  it("take an exact address, check it again, and give it up, each a line of the Audit log", async () => {
    const added = await server.answer("POST", "/api/agent-addresses", keeper, {}, { use: "browser", address: "http://127.0.0.1:4999" });
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    expect(await list(keeper)).toEqual([{ use: "browser", address: "http://127.0.0.1:4999", addresses: ["127.0.0.1"] }]);
    expect((await server.answer("POST", "/api/agent-addresses", keeper, {}, { use: "browser", address: "http://127.0.0.1:4999" })).status).toBe(409);
    expect((await server.answer("PUT", "/api/agent-addresses", keeper, {}, { use: "browser", previous: "http://127.0.0.1:4999", address: "http://127.0.0.1:4999" })).status).toBe(200);
    expect((await server.answer("PUT", "/api/agent-addresses", keeper, {}, { use: "browser", previous: "http://127.0.0.1:4999", address: "http://127.0.0.1:4998" })).status).toBe(200);
    // What the server keeps is in config.json, and no other route shows it to someone without the permission.
    let saved: { internalAddresses?: Array<{ use: string; port: number }> } = {};
    await server.restart((dir) => {
      saved = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
      // A time with the port's digits in it, which /api/config shows to anyone signed in.
      writeFileSync(join(dir, ROOM_FEED_SINCE_FILE), JSON.stringify({ version: 1, since: 1_798_544_998_903 }));
    });
    expect(saved.internalAddresses).toMatchObject([{ use: "browser", port: 4998 }]);
    expect(await list(keeper)).toMatchObject([{ port: undefined, address: "http://127.0.0.1:4998" }].map(({ address }) => ({ address })));
    const shown = (await server.answer("GET", "/api/config", manager)).body;
    expect(shown).not.toHaveProperty("internalAddresses");
    expect(JSON.stringify(shown)).not.toContain("127.0.0.1:4998");
    expect((await server.answer("DELETE", "/api/agent-addresses", keeper, {}, { use: "browser", address: "http://127.0.0.1:4998" })).status).toBe(200);
    expect(await list(keeper)).toEqual([]);
    expect((await audit()).map((line) => line.event)).toEqual(expect.arrayContaining(["agents.address-added", "agents.address-changed", "agents.address-removed"]));
  });

  it("take the MCP and polling lists, from a signed-in person and never from a request with nobody behind it", async () => {
    for (const use of ["mcp", "poll"]) {
      const address = "http://127.0.0.1:4997";
      expect((await server.answer("POST", "/api/agent-addresses", undefined, {}, { use, address })).status, use).toBe(401);
      expect((await server.answer("POST", "/api/agent-addresses", keeper, {}, { use, address })).status, use).toBe(200);
    }
    expect((await list(keeper)).map((entry) => entry.use)).toEqual(["mcp", "poll"]);
    expect((await server.answer("POST", "/api/agent-addresses", keeper, {}, { use: "mcp", address: "http://10.0.0.5:5432" })).status).toBe(400);
    for (const use of ["mcp", "poll"]) await server.answer("DELETE", "/api/agent-addresses", keeper, {}, { use, address: "http://127.0.0.1:4997" });
    expect(await list(keeper)).toEqual([]);
  });

  it("never take what is never released", async () => {
    for (const address of ["http://169.254.169.254", "http://[fdaa::3]:8080", "http://10.0.0.5:5432", "http://127.0.0.1:2375", "http://10.0.0.0/8", "http://*.local"]) {
      const answer = await server.answer("POST", "/api/agent-addresses", keeper, {}, { use: "apps", address });
      expect(answer.status, address).toBe(400);
    }
    expect(await list(keeper)).toEqual([]);
  });
});
