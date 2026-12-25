// A person's own MCP server is checked again at every call a boxed engine makes through the credential broker: what was
// true when the turn started is not enough (2026-12-17-21, PR 2). A real broker and a fake MCP server, all on loopback.
import { mkdtempSync, rmSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Audience } from "../audience.ts";
import { botBox, BOX_BROKER_PORT, type BoxBroker } from "../bot-box/box.ts";
import { brokerRemoteMcp, forgetBrokeredMcp } from "../bot-box/broker-mcp.ts";
import { openCredentialBroker, type CredentialBroker } from "../bot-box/broker.ts";
import type { AppConfig } from "../config.ts";
import type { McpServerSpec, RemoteMcpSpec } from "../contracts.ts";
import { RemoteMcpClient } from "../mcp-http.ts";
import { attachCustomMcp } from "../mcp-result-budget.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { personKeyOf } from "../person-key.ts";
import { startFakeHttpMcp, type FakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { createTeamConnectionsHost } from "./team-connections-host.ts";
import { usePlainFetchInTests } from "../safe-fetch.ts";

// The fake services this test starts listen on loopback, which the server never reaches.
usePlainFetchInTests();

const ADA = personKeyOf("id-ada"), BIA = personKeyOf("id-bia");
const AUDIENCES: Record<string, Audience> = { "ada-chat": `member:${ADA}` };
const KEY = "ada-own-key-000000";

describe.skipIf(process.platform === "win32")("a call to a person's own server", () => {
  let dir = "", own: FakeHttpMcp, company: FakeHttpMcp, credentials: CredentialBroker, bridge: Server, broker: BoxBroker;
  const state = { available: true, active: true, canChat: true, mayConnect: true, requester: ADA as string | null, throws: false };
  let host: ReturnType<typeof createTeamConnectionsHost>;
  let cfg: AppConfig;
  let mounted: Record<string, McpServerSpec>;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "dmz-own-mcp-calls-"));
    own = await startFakeHttpMcp({ exactPath: true, tools: [{ name: "read_notes" }] });
    company = await startFakeHttpMcp({ exactPath: true, tools: [{ name: "lookup_order" }] });
    credentials = await openCredentialBroker({ socketPath: join(dir, "broker.sock") });
    bridge = createServer((socket) => {
      const upstream = connect(credentials.socketPath);
      socket.pipe(upstream).pipe(socket);
      upstream.on("error", () => socket.destroy());
      socket.on("error", () => upstream.destroy());
    });
    await new Promise<void>((resolve) => bridge.listen(0, "127.0.0.1", resolve));
    broker = { port: (bridge.address() as AddressInfo).port, mintForThread: credentials.mintForThread, touchThread: credentials.touchThread, revoke: credentials.revoke, revokeThread: credentials.revokeThread, lookup: credentials.lookup };
    expect(BOX_BROKER_PORT).toBe(18080);
  });
  afterAll(async () => {
    forgetBrokeredMcp();
    await new Promise((resolve) => bridge.close(resolve));
    await credentials.close();
    await own.close();
    await company.close();
    rmSync(dir, { recursive: true, force: true });
  });

  afterEach(() => { vi.restoreAllMocks(); });
  beforeEach(async () => {
    forgetBrokeredMcp();
    Object.assign(state, { available: true, active: true, canChat: true, mayConnect: true, requester: ADA, throws: false });
    const data = mkdtempSync(join(dir, "data-"));
    cfg = { mcpServers: {
      notes: { type: "http", url: own.url, headers: {}, enabled: true },
      orders: { type: "http", url: company.url, headers: { Authorization: "Bearer company-orders" }, enabled: true },
    } } as unknown as AppConfig;
    host = createTeamConnectionsHost({
      team: { id: "in_0123", name: "this server" },
      server: {
        available: () => state.available, manages: () => false, active: () => { if (state.throws) throw new Error("identity.db is busy"); return state.active; },
        canChat: () => state.canChat, mayConnect: () => state.mayConnect, granted: () => true, botOwner: () => BIA, bots: () => [],
      },
      dataDir: data, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
      audienceOf: (threadId) => AUDIENCES[threadId] ?? "team", requester: () => state.requester,
      mint: () => "tok", mcpOAuth: new McpOAuthManager({ file: join(data, "mcp-oauth.json") }),
      botMcp: () => Object.fromEntries(Object.entries(cfg.mcpServers ?? {}).map(([name, raw]) => {
        const server = raw as { url: string; headers: Record<string, string> };
        return [name, { type: "http", url: server.url, headers: server.headers } as McpServerSpec];
      })),
      isOwnerLive: () => true,
      composio: { configured: () => false, mcpIntegration: async () => null, connectedServices: async () => ({}) } as never,
    });
    host.scopes.set("mcp", "notes", "person");
    host.people.putKey(ADA, "ada@acme.test", "notes", { url: own.url, header: "Authorization", value: `Bearer ${KEY}` });
    host.people.setBot(ADA, "bias", BIA, true);
    mounted = brokerRemoteMcp(await host.turnMcp({ id: "bias", name: "Scout" }, "ada-chat", "gen"), { botId: "bias", threadId: "ada-chat" }, broker);
  });

  /** One call as the engine makes it, and whether the server itself saw it. */
  const call = async (name: "notes" | "orders", tool: string) => {
    const server = name === "notes" ? own : company;
    const client = new RemoteMcpClient(mounted[name] as RemoteMcpSpec);
    const signal = AbortSignal.timeout(10_000);
    const before = server.seenPaths.length;
    try {
      await client.initialize("engine", signal);
      const answer = await client.request("tools/call", { name: tool, arguments: {} }, signal) as { isError?: boolean };
      return { ran: answer.isError !== true, reached: server.seenPaths.length > before };
    } catch {
      return { ran: false, reached: server.seenPaths.length > before };
    } finally {
      await client.close().catch(() => {});
    }
  };
  /** A tools/call alone, as an engine with a session already open sends it. */
  const rawCall = async () => {
    const before = own.seenPaths.length;
    const response = await fetch((mounted.notes as RemoteMcpSpec).url, {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "read_notes", arguments: {} } }),
    });
    return { status: response.status, body: await response.text(), reached: own.seenPaths.length > before };
  };

  it("runs while the turn is still theirs", async () => {
    expect(await call("notes", "read_notes")).toEqual({ ran: true, reached: true });
  });

  it("is left unmounted while they have no permission for connections of their own, and comes back with it, nothing connected again", async () => {
    state.mayConnect = false;
    expect(host.serves(ADA, "bias")).toBe(false);
    expect(host.turnPerson("ada-chat", "gen", "bias")).toBeNull();
    expect(await host.turnMcp({ id: "bias", name: "Scout" }, "ada-chat", "gen2")).not.toHaveProperty("notes");
    state.mayConnect = true;
    expect(host.serves(ADA, "bias")).toBe(true);
    expect(await host.turnMcp({ id: "bias", name: "Scout" }, "ada-chat", "gen3")).toHaveProperty("notes");
    expect(await call("notes", "read_notes")).toEqual({ ran: true, reached: true });
  });

  it.each([
    ["the person was deactivated", () => { state.active = false; }],
    ["they lost the bot", () => { state.canChat = false; }],
    ["they lost the permission to have connections of their own", () => { state.mayConnect = false; }],
    ["they took their connections from the bot", () => { host.people.setBot(ADA, "bias", BIA, false); }],
    ["someone else wrote into the turn", () => { state.requester = null; }],
    ["the server may hold no connections any more", () => { state.available = false; }],
    ["they disconnected", () => { host.people.deleteKey(ADA, "notes"); }],
    ["they saved another key", () => { host.people.putKey(ADA, "ada@acme.test", "notes", { url: own.url, header: "Authorization", value: "Bearer another-key-000000" }); }],
    ["the server went back to the company", () => { host.scopes.set("mcp", "notes", "team"); }],
    ["the company moved the server to another address", () => { (cfg.mcpServers!.notes as { url: string }).url = "https://elsewhere.example/mcp"; }],
    ["the check itself can't answer", () => { state.throws = true; }],
  ])("is refused before it leaves this server once %s", async (_why, change) => {
    change();
    const refused = await rawCall();
    expect(refused.reached).toBe(false);
    expect(JSON.parse(refused.body)).toMatchObject({ id: 7, result: { isError: true } });
    expect(refused.body).not.toContain(KEY);
  });

  describe("mounted outside the broker", () => {
    const turn = () => host.turnMcp({ id: "bias", name: "Scout" }, "ada-chat", "gen");
    const off: BoxBroker | null = null;

    it.each([
      ["this server has no broker", async () => brokerRemoteMcp(await turn(), { botId: "bias", threadId: "ada-chat" }, off)],
      ["its name is one the broker can't grant", async () => {
        const custom = await turn();
        return brokerRemoteMcp({ "bad.name": custom.notes!, orders: custom.orders! }, { botId: "bias", threadId: "ada-chat" }, broker);
      }],
      ["the mount names no conversation", async () => {
        const integrations: Parameters<typeof attachCustomMcp>[0] = {};
        attachCustomMcp(integrations, await turn(), cfg);
        return integrations.custom!;
      }],
    ])("is left out of the turn, key and all, when %s, and the company's stays", async (_why, mount) => {
      const out = await mount();
      expect(JSON.stringify(out)).not.toContain(KEY);
      expect(Object.keys(out)).toEqual(["orders"]);
    });

    it("keeps its check on the way the server mounts a turn, the lent servers beside it", async () => {
      vi.spyOn(botBox, "broker").mockReturnValue(broker);
      const integrations: Parameters<typeof attachCustomMcp>[0] = {};
      // As server/index.ts hands a turn's servers over.
      const lent = {};
      attachCustomMcp(integrations, { ...await turn(), ...lent }, cfg, { botId: "bias", threadId: "ada-chat" });
      mounted = integrations.custom!;
      expect(JSON.stringify(mounted)).not.toContain(KEY);
      state.active = false;
      expect((await rawCall()).reached).toBe(false);
    });
  });

  it("leaves a company server's calls as they were, whatever changed for the person", async () => {
    Object.assign(state, { active: false, canChat: false, requester: null, available: false });
    expect(await call("orders", "lookup_order")).toEqual({ ran: true, reached: true });
  });
});
