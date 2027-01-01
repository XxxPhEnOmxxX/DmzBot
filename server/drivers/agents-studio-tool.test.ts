import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, it, vi } from "vitest";

import { agentsMcp } from "./agents-mcp.ts";
import { callTool } from "./agents-call.ts";
import { callStudio, STUDIO_HINT, STUDIO_OPERATIONS_SCHEMA, STUDIO_TOOL } from "./agents-studio-tool.ts";

const calling = (answer: { ok: boolean; status: number; body: object }) => {
  const apiResponse = vi.fn(async (_path: string, _init?: { method?: string; body?: string }) => answer);
  return { apiResponse, call: (args: object, callId?: string) => callStudio(args as never, { botId: "b", threadId: "t", client: { apiResponse } as never, ...(callId ? { callId } : {}) }) };
};
const answered = (body: object, status = 200) => calling({ ok: status < 300, status, body });

it("costs at most 400 bytes in a list of tools, with no operation spelled there", () => {
  expect(Buffer.byteLength(JSON.stringify(STUDIO_TOOL)) + 1).toBeLessThanOrEqual(400);
  expect(JSON.stringify(STUDIO_TOOL)).not.toMatch(/set_bot_/);
});

it("hands over how to use it, the operations and the shape of the structure when called with nothing", async () => {
  const { call, apiResponse } = answered({ groups: [{ id: "unit:a", name: "Sales", bots: 2 }], outside: 1 });
  const { text, isError } = await call({});
  expect(isError).toBeUndefined();
  expect(JSON.parse(text)).toMatchObject({ how: expect.stringContaining("by id"), operations: STUDIO_OPERATIONS_SCHEMA, groups: [{ id: "unit:a" }], outside: 1 });
  expect(apiResponse).toHaveBeenCalledWith("/api/internal/studio");
});

it("looks for what it is given, and changes only with a reason and operations", async () => {
  const looking = answered({ nodes: [], more: 0, unread: [] });
  expect(JSON.parse((await looking.call({ look: "caixa, bot:a" })).text)).toEqual({ nodes: [], more: 0, unread: [] });
  expect(looking.apiResponse).toHaveBeenCalledWith("/api/internal/studio?look=caixa%2C%20bot%3Aa");
  const operations = [{ op: "pause", node: "bot:a", paused: true }], changing = answered({ applied: true, requestId: "r", undoable: true, detail: "Paused." }, 201);
  const { text } = await changing.call({ reason: "Asked", operations }, "7");
  expect(text).toContain("Paused.");
  expect(text).toMatch(/undo/i);
  const [path, init] = changing.apiResponse.mock.calls[0]!;
  expect([path, init!.method, JSON.parse(init!.body!)]).toEqual(["/api/internal/studio", "POST", { fromBotId: "b", fromThreadId: "t", reason: "Asked", operations, callId: "7" }]);
  expect((await answered({ applied: true, already: true, undoable: false, detail: "Paused." }, 201).call({ reason: "Asked", operations })).text).toMatch(/already/i);
});

it("tells how to list the past changes and take one back", async () => {
  const { how, operations } = JSON.parse((await answered({ groups: [], outside: 0 }).call({})).text);
  expect(how).toMatch(/look "changes"[\s\S]*undo/);
  expect(operations.items.properties.op.enum).toContain("undo");
  expect(operations.items.properties).toHaveProperty("change");
});

it("says a refusal as an error, with whom the name may be", async () => {
  const which = await answered({ error: "Say which.", code: "which", candidates: [{ id: "bot:a", name: "Ana" }] }, 409).call({ reason: "Asked", operations: [{ op: "pause", node: "Ana", paused: true }] });
  expect(which).toMatchObject({ isError: true, text: expect.stringMatching(/Say which\.[\s\S]*bot:a/) });
  expect(await answered({ error: "Nobody." }, 403).call({ look: "x" })).toEqual({ isError: true, text: "Nobody." });
});

const ENV = { DMZ_BOT_ID: "b", DMZ_THREAD_ID: "t", DMZ_COMMS_TOKEN: "x", DMZ_HARNESS_URL: "http://127.0.0.1:1", DMZ_AGENTS_TOOL_BRIDGE: "0" };
const asking = { reason: "Asked", operations: [{ op: "pause", node: "bot:a", paused: true, bot: "", server: null, app: "" }] };

it("sends each call with the engine's own number for it, or the request's, and no blank field", async () => {
  const sent: any[] = [];
  const harness = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.url === "/api/internal/studio") sent.push(JSON.parse(body));
    res.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ applied: true, requestId: "r", undoable: true, detail: "Paused." }));
  });
  await new Promise<void>((ready) => harness.listen(0, "127.0.0.1", ready));
  try {
    const answer = agentsMcp({ ...ENV, DMZ_STUDIO: "1", DMZ_HARNESS_URL: `http://127.0.0.1:${(harness.address() as AddressInfo).port}` });
    const call = (id: unknown, _meta?: object) => answer({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "studio", arguments: asking, ...(_meta ? { _meta } : {}) } } as never);
    expect(JSON.stringify(await call(4))).toContain("Paused.");
    await call(5, { "claudecode/toolUseId": "toolu_9" });
    expect(sent.map((one) => one.callId)).toEqual(["4", "toolu_9"]);
    expect(sent[0].operations).toEqual([{ op: "pause", node: "bot:a", paused: true }]);
  } finally { harness.closeAllConnections(); harness.close(); }
});

it("is no tool of a bot that was not given it", async () => {
  expect(await agentsMcp(ENV)({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "studio", arguments: {} } } as never)).toMatchObject({ error: { code: -32602 } });
});

// 2027-01-01-11: a model asked to pause a group went to group_setup and mcp_server, and offered to archive it instead.
it("says in its one line, and in the answers of the tools mistaken for it, that it pauses and blocks for one bot", async () => {
  expect(STUDIO_TOOL.description).toMatch(/pause.*whole group.*away from a single bot/i);
  const client = { api: async () => ({ groups: [] }), apiResponse: async () => ({ ok: true, status: 200, body: { text: "released to Sales" } }) };
  const ask = async (name: string, args: object, studio: boolean) => (await callTool(name, args as never, { botId: "b", threadId: "t", externalRuntime: false, sharedComputers: false, client: client as never, ...(studio ? { studio: true } : {}) })).text;
  for (const [name, args] of [["group_setup", {}], ["mcp_server", { action: "list" }], ["mcp_server", { action: "withdraw", name: "docs", bots: ["Ana"] }]] as const) {
    expect(await ask(name, args, true), name).toContain(STUDIO_HINT);
    expect(await ask(name, args, false), name).not.toContain("studio tool");
  }
});
