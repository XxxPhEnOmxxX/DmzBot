import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { useCodexTurns } from "../testing/codex-driver-turns.ts";

import { createCodexDoor } from "./codex-door.ts";

const servers: Server[] = [];
afterEach(() => { for (const server of servers.splice(0)) { server.closeAllConnections(); server.close(); } });

async function setup() {
  const asked: any[] = [];
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    asked.push(body);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(String(body.tool).startsWith("pay") ? { ok: false, error: "no" } : { ok: true }));
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const door = { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, token: "t" };
  const sent: any[] = [], passed: any[] = [];
  const codex = createCodexDoor(door, new Map([["crm_dmzbot", "crm"], ["web", "web"]]), new Set(["crm_dmzbot"]));
  const holds = (message: any) => codex.holds(message, (one) => passed.push(one), (reply) => sent.push(reply));
  return { asked, sent, passed, holds, codex, door };
}

const ask = (tool: string, more: Record<string, unknown> = {}, serverName = "crm_dmzbot") => ({ id: 7, method: "mcpServer/elicitation/request",
  params: { serverName, _meta: { codex_approval_kind: "mcp_tool_call", tool_params: { to: "x" } }, message: `Allow the ${serverName} MCP server to run tool "${tool}"?`, ...more } });

describe("Codex's approval of a call of a person's own server behind the door (2026-12-13-13, F4c2)", () => {
  it("asks the door first, by the server's own name, and lets the request go on as before only on a yes", async () => {
    const f = await setup();
    const message = ask("send_email");
    expect(f.holds(message)).toBe(true);
    await expect.poll(() => f.passed.length).toBe(1);
    expect(f.asked).toEqual([{ server: "crm", tool: "send_email", arguments: { to: "x" } }]);
    expect(f.sent).toEqual([]);
    // The request coming back through is not held twice.
    expect(f.holds(f.passed[0])).toBe(false);
  });

  it("declines what the door refuses, without a card", async () => {
    const f = await setup();
    expect(f.holds(ask("pay_invoice"))).toBe(true);
    await expect.poll(() => f.sent).toEqual([{ jsonrpc: "2.0", id: 7, result: { action: "decline" } }]);
    expect(f.passed).toEqual([]);
  });

  it("leaves every other request alone", async () => {
    const f = await setup();
    expect(f.holds(ask("list_bots", {}, "agents"))).toBe(false);
    expect(f.holds({ id: 1, method: "item/commandExecution/requestApproval", params: {} })).toBe(false);
    expect(createCodexDoor(undefined, new Map([["crm_dmzbot", "crm"]]), new Set()).holds(ask("send_email"), () => {}, () => {})).toBe(false);
    expect(f.asked).toEqual([]);
  });

  it("judges the tool a tool search runs, and not the search itself", async () => {
    const f = await setup();
    expect(f.holds(ask("search_tools"))).toBe(false);
    expect(f.holds(ask("call_tool", { _meta: { codex_approval_kind: "mcp_tool_call", tool_params: { name: "pay_invoice", arguments: { n: 1 } } } }))).toBe(true);
    await expect.poll(() => f.asked).toEqual([{ server: "crm", tool: "pay_invoice", arguments: { n: 1 } }]);
  });

  it("takes a tool called like the search for the server's own where no search is mounted", async () => {
    const f = await setup();
    expect(f.holds(ask("search_tools", {}, "web"))).toBe(true);
    await expect.poll(() => f.asked).toEqual([{ server: "web", tool: "search_tools", arguments: { to: "x" } }]);
  });

  it("names the server a step ran on as the door does", async () => {
    const { codex } = await setup();
    expect([codex.serverName("crm_dmzbot"), codex.serverName("agents")]).toEqual(["crm", "agents"]);
  });
});

describe("a Codex turn with a person's own server behind the door (fake app-server)", () => {
  const fx = useCodexTurns();

  it.each([
    ["pay_invoice", { action: "decline" }],
    ["send_email", { action: "accept", content: {} }],
  ])("answers the approval of %s after asking the door, under full access", async (tool, decision) => {
    const f = await setup();
    await fx.create({ mode: "mcp-elicitation" });
    const dump = join(fx.scratch, "door.json");
    Object.assign(process.env, { FAKE_CODEX_DUMP: dump, FAKE_CODEX_ASK_SERVER: "crm", FAKE_CODEX_ASK_TOOL: tool });
    try {
      await fx.instance.adapter.sendTurn({ threadId: `t-door-${tool}`, text: "go", approvalMode: "full", integrations: {
        custom: { crm: { command: process.execPath, args: ["crm.mjs"], env: {} } }, mcpDoor: f.door } });
      await fx.recorder.until((e) => e.type === "turn.completed");
    } finally {
      delete process.env.FAKE_CODEX_ASK_SERVER;
      delete process.env.FAKE_CODEX_ASK_TOOL;
    }
    expect(f.asked).toEqual([{ server: "crm", tool, arguments: {} }]);
    expect(JSON.parse(readFileSync(dump, "utf8")).decision).toEqual(decision);
    expect(fx.recorder.events.some((e) => e.type === "request.opened")).toBe(false);
  });
});

describe("a Codex turn with a person's own server by address (fake app-server)", () => {
  const fx = useCodexTurns();

  // Its calls go through our proxy, so the proxy holds the door: it asks, marks the result, and Codex's own approval is
  // not asked about twice (a second asking would spend the person's yes). Full access included, whatever Codex asks then.
  it("puts the door in the proxy, and leaves Codex's approval of that call as it was", async () => {
    const f = await setup();
    await fx.create({ mode: "mcp-elicitation" });
    const dump = join(fx.scratch, "door-url.json");
    Object.assign(process.env, { FAKE_CODEX_DUMP: dump, FAKE_CODEX_ASK_SERVER: "crm", FAKE_CODEX_ASK_TOOL: "send_email" });
    try {
      await fx.instance.adapter.sendTurn({ threadId: "t-door-url", text: "go", approvalMode: "full", integrations: {
        custom: { crm: { type: "http", url: "https://crm.example/mcp", headers: {} } }, mcpDoor: f.door } });
      await fx.recorder.until((e) => e.type === "turn.completed");
    } finally {
      delete process.env.FAKE_CODEX_ASK_SERVER;
      delete process.env.FAKE_CODEX_ASK_TOOL;
    }
    const seen = JSON.parse(readFileSync(dump, "utf8"));
    const config = seen.calls.find((call: any) => call.method === "thread/start").params.config;
    const mount = config["mcp_servers.crm"] ?? config.mcp_servers?.crm ?? { env: config["mcp_servers.crm.env"], env_vars: config["mcp_servers.crm.env_vars"] };
    // The server's name is the mount's own, as two mounts differ in it; the bearer goes by name only.
    expect(mount.env).toMatchObject({ DMZ_MCP_DOOR_SERVER: "crm" });
    expect(mount.env_vars).toEqual(expect.arrayContaining(["DMZ_MCP_DOOR_URL", "DMZ_MCP_TOKEN_DOOR"]));
    expect(mount.env_vars).not.toContain("DMZ_MCP_DOOR_SERVER");
    expect(JSON.stringify(config)).not.toContain('"t"');
    expect(seen.env.DMZ_MCP_TOKEN_DOOR).toBe("t");
    expect(f.asked).toEqual([]);
    expect(seen.decision).toEqual({ action: "accept", content: {} });
  });
});
