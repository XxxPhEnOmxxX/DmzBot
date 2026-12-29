import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { toolData } from "../connected-reads.ts";
import { burgerTurn, type BurgerHostDeps } from "./turn-host.ts";

const events = { items: [{ id: "e1", summary: "Standup" }] };
const answer = JSON.stringify({ successful: true, data: { results: [{ tool_slug: "GOOGLECALENDAR_EVENTS_LIST", response: { successful: true, data: events } }] } });
const rpcResult = (id: unknown) => ({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: answer }] } });

let server: Server | undefined;
afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

async function hostAnswering(contentType: string, render: (id: unknown) => string): Promise<BurgerHostDeps> {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => { raw += chunk.toString(); });
    req.on("end", () => {
      res.writeHead(200, { "content-type": contentType });
      res.end(render((JSON.parse(raw) as { id: unknown }).id));
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    cwd: () => "/tmp",
    mint: () => "token",
    browser: async () => null,
    publish: () => {},
    mayEditBurgers: () => false,
  };
}

describe("burgerTurn internal answers", () => {
  const frame = { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: {} } };
  const call = async (host: BurgerHostDeps) =>
    burgerTurn(host, { botId: "b", threadId: "t", generation: "g" }, "Bearer agents").internal("connectors", "/api/internal/connectors/mcp", frame, new AbortController().signal);

  it("reads a connected-app answer sent as JSON", async () => {
    const host = await hostAnswering("application/json", (id) => JSON.stringify(rpcResult(id)));
    expect(await call(host)).toEqual({ ok: true, body: rpcResult(7), status: 200 });
  });

  it("reads the same answer when the connected-apps service sends it as an event stream", async () => {
    const host = await hostAnswering("text/event-stream", (id) => `event: message\ndata: ${JSON.stringify(rpcResult(id))}\n\n`);
    const reply = await call(host);
    expect(reply).toEqual({ ok: true, body: rpcResult(7), status: 200 });
    expect(toolData("GOOGLECALENDAR_EVENTS_LIST", reply.body)).toEqual(events);
  });
});

describe("burgerTurn's bearer for the agents routes", () => {
  const signal = new AbortController().signal;
  /** The bearer each call arrives with, for a run in a chat or one with no agents bearer. */
  async function bearers(authorization: string | undefined): Promise<Array<[string, unknown]>> {
    const seen: Array<[string, unknown]> = [];
    server = createServer((req, res) => { seen.push([`${req.method} ${req.url}`, req.headers.authorization]); req.resume(); res.end("{}"); });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const host: BurgerHostDeps = { port: (server.address() as AddressInfo).port, cwd: () => "/tmp", mint: () => "other", mintLookup: () => "lookup", browser: async () => null, publish: () => {}, mayEditBurgers: () => false };
    const run = burgerTurn(host, { botId: "b", threadId: "t", generation: "g" }, authorization);
    await run.internal("agents", "/api/internal/agents?self=b", undefined, signal);
    await run.internal("agents", "/api/internal/assignment-status?id=r1", undefined, signal);
    await run.internal("agents", "/api/internal/rooms", undefined, signal);
    await run.internal("agents", "/api/internal/coordinate-bots", {}, signal);
    return seen;
  }

  it("is the server's own for what a step looks up, and the bot's for everything it does", async () => {
    expect(await bearers("Bearer bots")).toEqual([
      ["GET /api/internal/agents?self=b", "Bearer lookup"], ["GET /api/internal/assignment-status?id=r1", "Bearer lookup"],
      ["GET /api/internal/rooms", "Bearer bots"], ["POST /api/internal/coordinate-bots", "Bearer bots"],
    ]);
  });

  it("is none for a run that has none, as a routine's script", async () => {
    expect(await bearers(undefined)).toEqual([]);
  });
});
