// The agents' internet access on the real server in server mode (2026-12-14-28): who holds agents.network reads and
// changes it, every change is a line of the Audit log, a bot's own list is on the wire, and the inherited network
// connectors answer nobody.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string, keeper: string, manager: string;

beforeAll(async () => {
  server = await startIdentityServer({});
  owner = server.ownerCookie();
  keeper = server.cookieFor(["agents.network"]);
  manager = server.cookieFor(["connectors.manage", "server.manage", "audit.view"]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

const audit = async () => ((await server.answer("GET", "/api/identity/audit?type=agents", owner)).body.events ?? []) as { event: string; details: Record<string, unknown> }[];

describe("the agents' internet access of a server", () => {
  it("is for who holds agents.network alone", async () => {
    for (const [method, path] of [["GET", "/api/agent-network"], ["PUT", "/api/agent-network"], ["GET", "/api/agent-network/destinations"]] as const) {
      expect((await server.answer(method, path, manager, {}, { mode: "free", destinations: [] })).status, `${method} ${path}`).toBe(403);
    }
    expect((await server.answer("GET", "/api/agent-network", keeper)).body).toEqual({ mode: "free", destinations: [] });
    expect((await server.answer("GET", "/api/agent-network/destinations", keeper)).body).toEqual({ destinations: [] });
  });

  it("is changed and kept across a restart, a line of the Audit log", async () => {
    const put = await server.answer("PUT", "/api/agent-network", keeper, {}, { mode: "allowlist", destinations: ["api.example.com"] });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    await server.restart();
    expect((await server.answer("GET", "/api/agent-network", keeper)).body).toEqual({ mode: "allowlist", destinations: ["api.example.com"] });
    expect((await audit()).find((line) => line.event === "agents.network-changed")?.details).toMatchObject({ scope: "server", mode: "allowlist", added: "api.example.com" });
  });

  it("takes a bot's own list, shows it with the bot and records the change", async () => {
    const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Scout" });
    const id = (made.body as { bot: { id: string } }).bot.id;
    const patched = await server.answer("PATCH", `/api/bots/${id}`, owner, {}, { networkAllow: ["api.example.com"] });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    const bots = (await server.answer("GET", "/api/bots", owner)).body as { bots: { id: string; networkAllow?: string[] }[] };
    expect(bots.bots.find((bot) => bot.id === id)?.networkAllow).toEqual(["api.example.com"]);
    expect((await audit()).find((line) => line.details.scope === "bot")?.details).toMatchObject({ bot: "Scout", added: "api.example.com" });
  });

  it("lets agents.network alone change the list of a bot it sees, and nothing of a bot it does not", async () => {
    const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Shared" });
    const id = (made.body as { bot: { id: string } }).bot.id;
    expect((await server.answer("PATCH", `/api/bots/${id}`, keeper, {}, { networkAllow: ["api.example.com"] })).status).toBe(404);
    expect((await server.answer("PATCH", `/api/bots/${id}`, owner, {}, { visibility: "everyone" })).status).toBe(200);
    expect((await server.answer("PATCH", `/api/bots/${id}`, keeper, {}, { networkAllow: ["api.example.com"], name: "Mine" })).status).toBe(403);
    const patched = await server.answer("PATCH", `/api/bots/${id}`, keeper, {}, { networkAllow: ["api.example.com"] });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
  });

  it("answers nobody on the inherited network connectors, the owner neither", async () => {
    for (const method of ["GET", "POST"]) expect((await server.answer(method, "/api/network-connectors", owner, {}, { name: "Office", sites: ["a.corp:443"] })).status, method).toBe(404);
  });
});
