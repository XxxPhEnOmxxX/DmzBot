// Payment in a marked conversation: what a connected-app call that moves money does today, under each sending rule, with a
// person in the conversation and in a routine. Fake engine and a fake connected-apps backend on loopback; nothing real.
import { readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { COMPANY_APPS } from "./testing/company-apps.ts";

/** Whether a payment waits on a card in a marked conversation whatever the bot's rule says. */
const PAYMENT_ASKS_IN_MARKED = false;

let broker: Server;
let origin = "";
const relayed: string[] = [];

beforeAll(async () => {
  broker = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    res.setHeader("content-type", "application/json");
    const url = req.url ?? "";
    if (url.includes("/connectors/connected")) return res.end(JSON.stringify({ services: { stripe: { connected: true } } }));
    if (url.includes("/tool_router/session")) {
      return res.end(JSON.stringify({ session_id: "fixture-session", mcp: { type: "http", url: `${origin}/mcp` },
        config: { user_id: "fixture-user", multi_account: { enable: true, max_accounts_per_toolkit: 10, require_explicit_selection: true } } }));
    }
    if (url === "/mcp") {
      if (body.method === "tools/call") relayed.push(body.params.name);
      const result = body.method === "tools/list" ? { tools: [] } : body.method === "tools/call"
        ? { content: [{ type: "text", text: "relay-ok" }] }
        : { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fixture", version: "1" } };
      return res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id ?? null, result }));
    }
    return res.end(JSON.stringify({ items: [{ slug: "stripe", connected_account: { id: "fixture-account", status: "ACTIVE" } }] }));
  });
  await new Promise<void>((resolve) => broker.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(broker.address() as { port: number }).port}`;
});
afterAll(async () => { await new Promise<void>((resolve) => broker.close(() => resolve())); });

type Rule = { policy: "ask" | "allow" } | undefined;
const call = (tool: string) => ({ server: "composio", tool, arguments: { amount: 42 } });
/** Reading through a connector is what marks the conversation. */
const READ = call("STRIPE_LIST_CHARGES");
const PAYMENTS = ["STRIPE_CREATE_CHARGE", "STRIPE_PAY_INVOICE", "STRIPE_CREATE_TRANSFER"];

async function setup(rule: Rule) {
  const session = await launchVerificationServer({ ...process.env, ...COMPANY_APPS, DMZ_COMPOSIO_API: origin, COMPOSIO_API_KEY: "ak_isolated_fixture" },
    undefined, undefined, undefined, { scripted: true }, [], undefined, undefined,
    (config) => { config.composio = { apiKey: "ak_isolated_fixture", userId: "fixture-user", sessionId: "fixture-session" }; });
  const api = async (path: string, body?: unknown, method = "POST"): Promise<any> => (await session.api!(method, path, body)).body;
  const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  const bot = (await cli("new-bot", "--name", "Clive")).bot;
  await api(`/api/bots/${bot.id}`, { approvalMode: "full", ...(rule ? { outbound: rule } : {}) }, "PATCH");
  const plan = (value: unknown) => writeFileSync(join(session.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: value }));
  const cards = async () => {
    const threads = ((await api("/api/bots", undefined, "GET")).bots as Array<any>).find((one) => one.id === bot.id).tasks as Array<{ threadId: string }>;
    const rows = await Promise.all(threads.map(async (thread) => (await api(`/api/threads/${thread.threadId}/messages`, undefined, "GET")).messages as Array<any>));
    return rows.flat().filter((message) => message.card?.outboundRequest);
  };
  const log = () => readFileSync(session.info.logPath, "utf8");
  return { session, api, cli, bot, plan, cards, log };
}

for (const [label, rule] of [["sends without asking", { policy: "allow" }], ["always asks", { policy: "ask" }], ["has no rule", undefined]] as const) {
  const asks = PAYMENT_ASKS_IN_MARKED || rule?.policy !== "allow";
  it.each(PAYMENTS)(`with a person, a bot that ${label}: %s ${asks ? "waits on a card" : "goes out with no card"}`, async (payment) => {
    const f = await setup(rule);
    try {
      relayed.length = 0;
      f.plan({ steps: [READ, call(payment)], reply: "Done" });
      await f.cli("send", "--bot", f.bot.id, "--task", f.bot.activeTaskId, "--text", "Read the charges, then pay");
      expect((await f.cli("wait", "--bot", f.bot.id, "--task", f.bot.activeTaskId, "--timeout", "60")).status, f.log().slice(-3_000)).toBe(asks ? "needs-user" : "settled");
      expect(await f.cards()).toHaveLength(asks ? 1 : 0);
      expect(relayed).toEqual(asks ? ["STRIPE_LIST_CHARGES"] : ["STRIPE_LIST_CHARGES", payment]);
    } finally { await f.session.close(); }
  }, 120_000);
}

// A routine is nobody's conversation: the mark's door does not apply to it, and only the bot's rule decides here.
for (const [label, rule, asks] of [["sends without asking", { policy: "allow" }, false], ["always asks", { policy: "ask" }, true], ["has no rule", undefined, false]] as const) {
  it(`in a routine, a bot that ${label}: the payment ${asks ? "waits on a card" : "goes out with no card"}`, async () => {
    const f = await setup(rule);
    try {
      relayed.length = 0;
      f.plan({ steps: [READ, call(PAYMENTS[0]!)], reply: "Ran" });
      const made = await f.api("/api/routines", { name: "Pay", botId: f.bot.id, prompt: "Read the charges, then pay.", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true });
      await f.api(`/api/routines/${made.routine.id}/run`, {});
      if (asks) await expect.poll(async () => (await f.cards()).length, { timeout: 60_000 }).toBe(1);
      else {
        await expect.poll(async () => ((await f.api("/api/routines", undefined, "GET")).runs as Array<{ status: string }>).map((run) => run.status), { timeout: 60_000 }).toEqual(["completed"]);
        expect(await f.cards()).toEqual([]);
      }
      expect(relayed).toEqual(asks ? ["STRIPE_LIST_CHARGES"] : ["STRIPE_LIST_CHARGES", PAYMENTS[0]]);
    } finally { await f.session.close(); }
  }, 120_000);
}
