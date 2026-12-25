import { rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { json, readBody } from "../harness/http.ts";
import { McpRequestService, type McpApplied } from "../host/mcp-requests.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store } from "../store.ts";
import { createBotMessageRoutes, type BotMessageRouteDeps } from "./bot-messages.ts";
import { dispatchRoutes } from "./table.ts";
import { ownerTestSession, testSession } from "../testing/session.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const servers: Server[] = [];

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

it("lets an admin's session turn an MCP card on while another bot is busy", async () => {
  const store = new Store(() => sonnet);
  const kiwi = store.createBot({ name: "Kiwi" });
  const clive = store.createBot({ name: "Clive" });
  const apply = vi.fn(async (): Promise<McpApplied> => ({ state: "applied", text: "Turned on MCP server linear." }));
  const cards = new McpRequestService({ store, apply, answer: () => true, decide: () => {} });
  const { requestId } = cards.propose({ botId: kiwi.id, threadId: kiwi.threadId, action: "enable", name: "linear", targetHash: "0".repeat(64) }, "https://mcp.linear.app/mcp");
  const deps = {
    store, routines: () => null, activeGroupTurnForBot: () => null,
    requestBehavior: (value: unknown) => (value === "allow" || value === "deny" || value === "answer" ? value : null),
    answeredIn: (threadId: string) => threadId,
    cardAnswerRefusal: () => null,
    answeringCardAs: async (_auth: RequestAuth, _threadId: string, _requestId: string, work: () => Promise<unknown>) => { await work(); },
    resolveAndSendTrust: () => false,
    resolveAndSendMcp: async (res: Parameters<BotMessageRouteDeps["resolveAndSendMcp"]>[0], args: Parameters<BotMessageRouteDeps["resolveAndSendMcp"]>[1]) => {
      const outcome = await cards.respond(args);
      if (!outcome) return false;
      json(res, outcome.status, outcome.body);
      return true;
    },
  } as unknown as BotMessageRouteDeps;
  const routes = [createBotMessageRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const auth = ownerTestSession();
    try {
      if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, {});
    } catch (error) {
      json(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const allow = async () => {
    const response = await fetch(`${base}/api/threads/${kiwi.threadId}/respond`, {
      method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ requestId, behavior: "allow" }),
    });
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };

  store.setTaskActivity(clive.id, clive.threadId, "working");
  expect(store.bot(clive.id)?.busy).toBe(true);
  expect(await allow()).toMatchObject({ status: 200, body: { ok: true, result: { state: "applied" } } });
  expect(apply).toHaveBeenCalledOnce();
});

// An MCP card changes what the company's bots reach: whoever answers it must hold connectors.manage at that moment, read
// from their own session, whoever's conversation it is (2026-12-17-21).
it.each(["a private chat", "a room"] as const)("lets a company server's card in %s be turned on only by a session that manages connectors now", async (where) => {
  const store = new Store(() => sonnet);
  const kiwi = store.createBot({ name: "Kiwi" });
  const threadId = where === "a room" ? store.createGroup("Ops", [kiwi.id]).threadId : kiwi.threadId;
  const apply = vi.fn(async (): Promise<McpApplied> => ({ state: "applied", text: "Turned on MCP server linear." }));
  const cards = new McpRequestService({ store, apply, answer: () => true, decide: () => {}, needsManager: () => true });
  const { requestId } = cards.propose({ botId: kiwi.id, threadId, action: "enable", name: "linear", targetHash: "0".repeat(64) }, "https://mcp.linear.app/mcp",
    undefined, where === "a room" ? { botId: kiwi.id, name: "Kiwi", color: "#000" } : undefined);
  const permissions = { ada: new Set<string>(["connectors.manage"]), bia: new Set<string>() };
  const deps = {
    store, routines: () => null, activeGroupTurnForBot: () => null,
    requestBehavior: (value: unknown) => (value === "allow" || value === "deny" || value === "answer" ? value : null),
    answeredIn: (id: string) => id, cardAnswerRefusal: () => null, resolveAndSendTrust: () => false,
    answeringCardAs: async (_auth: RequestAuth, _threadId: string, _requestId: string, work: () => Promise<unknown>) => { await work(); },
    resolveAndSendMcp: async (res: Parameters<BotMessageRouteDeps["resolveAndSendMcp"]>[0], args: Parameters<BotMessageRouteDeps["resolveAndSendMcp"]>[1]) => {
      const outcome = await cards.respond(args);
      if (!outcome) return false;
      json(res, outcome.status, outcome.body);
      return true;
    },
  } as unknown as BotMessageRouteDeps;
  const routes = [createBotMessageRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const who = req.headers["x-who"] as "ada" | "bia";
    // The permission set is the live one the test edits: may() reads it at the moment of the press.
    const base = testSession({ email: who });
    const auth = { ...base, principal: { ...(base.kind === "session" ? base.principal! : {}), permissions: permissions[who] } } as unknown as RequestAuth;
    try {
      if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, {});
    } catch (error) {
      json(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const press = async (who: string, behavior: "allow" | "deny" = "allow") => {
    const response = await fetch(`${base}/api/threads/${threadId}/respond`, {
      method: "POST", headers: { "content-type": "application/json", origin: base, "x-who": who }, body: JSON.stringify({ requestId, behavior }),
    });
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };

  expect(await press("bia")).toMatchObject({ status: 403, body: { errorKey: "serverError.agents.permission" } });
  // Ada asked while she still could, and lost the permission before answering.
  permissions.ada.delete("connectors.manage");
  expect((await press("ada")).status).toBe(403);
  expect(apply).not.toHaveBeenCalled();
  permissions.ada.add("connectors.manage");
  expect(await press("ada")).toMatchObject({ status: 200, body: { result: { state: "applied" } } });
  expect(apply).toHaveBeenCalledOnce();
});

it("lets anyone who may answer the card turn it down", async () => {
  const store = new Store(() => sonnet);
  const kiwi = store.createBot({ name: "Kiwi" });
  const apply = vi.fn();
  const cards = new McpRequestService({ store, apply, answer: () => true, decide: () => {}, needsManager: () => true });
  const { requestId } = cards.propose({ botId: kiwi.id, threadId: kiwi.threadId, action: "enable", name: "linear", targetHash: "0".repeat(64) }, "https://mcp.linear.app/mcp");
  expect(await cards.respond({ botId: kiwi.id, threadId: kiwi.threadId, requestId, behavior: "deny", manages: false })).toMatchObject({ status: 200 });
  expect(apply).not.toHaveBeenCalled();
});

it("hands a card answer who is answering: their permissions, their browser session and who they are", async () => {
  const store = new Store(() => sonnet);
  const kiwi = store.createBot({ name: "Kiwi" });
  const seen: unknown[] = [];
  const deps = {
    store, routines: () => null, activeGroupTurnForBot: () => null,
    requestBehavior: () => "allow" as const,
    answeredIn: (threadId: string) => threadId,
    cardAnswerRefusal: () => null,
    answeringCardAs: async (_auth: RequestAuth, _threadId: string, _requestId: string, work: () => Promise<unknown>) => { await work(); },
    resolveAndSendTrust: () => false,
    resolveAndSendTeamSetup: async () => false,
    resolveAndSendMcp: async (res: Parameters<BotMessageRouteDeps["resolveAndSendMcp"]>[0], args: Parameters<BotMessageRouteDeps["resolveAndSendMcp"]>[1]) => { seen.push(args); json(res, 200, {}); return true; },
  } as unknown as BotMessageRouteDeps;
  const cards = new McpRequestService({ store, apply: async () => ({ state: "applied", text: "" }), answer: () => true, decide: () => {} });
  const { requestId } = cards.propose({ botId: kiwi.id, threadId: kiwi.threadId, action: "release", name: "erp", targetHash: "h", bots: ["all"] }, "Every bot");
  const auth = ownerTestSession();
  const route = createBotMessageRoutes(deps);
  const server = createServer((req, res) => {
    void dispatchRoutes([route], { req, res, url: new URL(req.url ?? "/", "http://localhost"), path: req.url ?? "/", method: req.method ?? "GET", auth, json, readBody });
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await fetch(`${base}/api/threads/${kiwi.threadId}/respond`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ requestId, behavior: "allow" }) });
  expect(seen).toEqual([expect.objectContaining({ manages: true, network: true, browser: true, person: auth.kind === "session" ? auth.session.userId : "" })]);
});
