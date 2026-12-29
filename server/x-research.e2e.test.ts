// End-to-end coverage for research through treg on a real server and a real agents proxy: which bots are shown the X
// and research tools, and where their calls go. One loopback stub stands in for treg (DMZ_TREG_URL, for a person's own
// treg key). No external service is reached.
import { createServer, type Server } from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

// The owner's session: an answer outside 2xx throws, as the API client it stands for does.
const request = async (path: string, options: RequestInit, auth: { cookie: string }, url: string): Promise<any> => {
  const init = { ...options, headers: { "content-type": "application/json" } };
  const response = await fixtureFetch(url + path, init, auth);
  const body = await response.json();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(body)}`);
  return body;
};

interface Seen { method: string; path: string; authorization: string | undefined; tregToken: string | undefined; idempotencyKey: string | undefined; body: unknown }
const OWN_KEY = "treg_e2e_own_key";
const RESEARCH_TOOLS = ["x_search", "research_search", "research_endpoint", "research_call"];
const POSTS = { output: { data: { items: [
  { id: "2107987482155561188", authorUsername: "maus", authorName: "Maus", createdUtc: 1791418354, text: "DmzBot searched X", likeCount: 4, viewCount: 120 },
], nextCursor: "" } } };
const PEOPLE_ROW = { id: "apollo.people.search", name: "Find people", method: "GET", platform: "people", cost: { usd: 0.002, type: "per_call" }, input: { type: "object" } };

/** treg at the root (own key, X-Treg-Token). Anything else is a 404. */
async function serveStub(seen: Seen[]): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => { raw += chunk; });
    req.on("end", () => {
      const path = req.url ?? "";
      seen.push({ method: req.method ?? "", path, authorization: req.headers.authorization, tregToken: req.headers["x-treg-token"] as string | undefined,
        idempotencyKey: req.headers["idempotency-key"] as string | undefined, body: raw ? JSON.parse(raw) : undefined });
      const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "content-type": "application/json", ...headers });
        res.end(JSON.stringify(body));
      };
      const own = req.headers["x-treg-token"] === OWN_KEY;
      if (own && path === "/auth/me") return send(200, { org_id: "org-e2e" });
      if (own && path === "/orgs/org-e2e/balance?limit=1") return send(200, { balance_micro: 4_250_000 });
      if (own && path === "/call/anyapi.x.search.posts") return send(200, POSTS, { "x-treg-cost-micro": "750" });
      if (own && path === "/catalog/endpoints/apollo.people.search") return send(200, { endpoint: PEOPLE_ROW });
      if (own && path === "/call/apollo.people.search?q_organization_domains=dmzbot.example") return send(200, { people: [{ name: "Maus" }] }, { "x-treg-cost-micro": "2000", "x-treg-call-id": "call-e2e" });
      send(404, { error: "not_found" });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no stub port");
  return { server, url: `http://127.0.0.1:${address.port}` };
}

async function withFixture(test: (f: any) => Promise<void>, options: { ownKey: boolean }) {
  const seen: Seen[] = [];
  const stub = await serveStub(seen);
  const env = { DMZ_TREG_URL: stub.url };
  const session = await launchVerificationServer({ ...process.env, ...env }, undefined, undefined, undefined, { scripted: true }, []);
  const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  const api = (path: string, body?: unknown, method = "POST") =>
    request(path, body === undefined ? {} : { method, body: JSON.stringify(body) }, session.auth!, session.info.url) as Promise<any>;
  const planPath = join(session.info.dataDir, "room-plan.json");
  const turnFor = (botId: string) => {
    const lines = existsSync(planPath + ".evidence.jsonl") ? readFileSync(planPath + ".evidence.jsonl", "utf8").trim().split("\n").filter(Boolean) : [];
    return lines.map((line) => JSON.parse(line)).filter((entry: any) => entry.botId === botId).at(-1);
  };
  try {
    if (options.ownKey) await api("/api/config", { treg: { key: OWN_KEY } }, "PUT");
    await test({
      api,
      seen,
      status: () => api("/api/x/status?refresh=1", undefined, "GET"),
      /** Everything the bot's engine was started with in its latest turn: argv, environment, prompt, system prompt, tool servers. */
      engineLaunch: () => readFileSync(session.fixtureDumpPath, "utf8"),
      newBot: async (name: string) => (await cli("new-bot", "--connect", "research", "--name", name)).bot,
      /** Runs one turn of `bot` with these tool steps; answers its listed tools and each step's tool result. */
      turn: async (bot: any, steps: Array<{ tool: string; arguments: unknown }>, options: { failing?: boolean } = {}) => {
        writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps, reply: "Done." } }));
        await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Research this.");
        const settled = (await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status;
        if (!options.failing) expect(settled).toBe("settled");
        const evidence = turnFor(bot.id).evidence;
        return {
          evidence: JSON.stringify(evidence),
          listed: evidence[0].result.tools,
          tools: evidence[0].result.tools.map((tool: any) => tool.name) as string[],
          results: evidence.filter((entry: any) => entry.step).map((entry: any) => {
            if (options.failing) return entry.response.result.content[0].text;
            expect(entry.response.result.isError, entry.response.result.content?.[0]?.text).toBeFalsy();
            return JSON.parse(entry.response.result.content[0].text);
          }),
        };
      },
    });
  } finally {
    stub.server.close();
    await session.close();
  }
}

const SEARCH = { tool: "x_search", arguments: { query: "dmzbot" } };
const PEOPLE = { tool: "research_call", arguments: { id: "apollo.people.search", params: { q_organization_domains: "dmzbot.example" } } };

it("shows no research tools without a treg key or a Cloud plan, even to a bot switched on", async () => withFixture(async (f) => {
  const config = await f.api("/api/config", undefined, "GET");
  expect(await f.status()).toEqual({ using: null, ownKey: false, included: false });
  expect(config.xResearch).toEqual({ included: false });
  expect(config.treg).toEqual({ configured: false });
  const bot = await f.newBot("No research");
  await f.api("/api/bots/" + bot.id, { xResearch: true }, "PATCH");
  const { tools } = await f.turn(bot, []);
  for (const tool of RESEARCH_TOOLS) expect(tools).not.toContain(tool);
  expect(f.seen).toEqual([]);
}, { ownKey: false }), 90_000);

it("with the person's own treg key, every bot has the tools by default and calls go straight to treg", async () => withFixture(async (f) => {
  expect((await f.api("/api/config", undefined, "GET")).treg).toEqual({ configured: true, last4: OWN_KEY.slice(-4) });
  expect(await f.status()).toEqual({ using: "own", ownKey: true, included: false });
  expect(await f.api("/api/keys/test", { provider: "treg" })).toEqual({ ok: true, check: "treg", balanceUsd: 4.25 });
  const bot = await f.newBot("Own key");
  expect(bot.xResearch).toBeUndefined();
  const { tools, results } = await f.turn(bot, [SEARCH, PEOPLE]);
  expect(tools).toEqual(expect.arrayContaining(RESEARCH_TOOLS));
  expect(results[0].posts).toEqual([expect.objectContaining({ id: "2107987482155561188", author: "@maus", text: "DmzBot searched X" })]);
  expect(results[1]).toEqual({ result: { people: [{ name: "Maus" }] }, cost: "$0.0020", callId: "call-e2e" });
  const calls = f.seen.filter((seen: Seen) => !seen.path.startsWith("/auth/") && !seen.path.startsWith("/orgs/"));
  expect(calls.map((seen: Seen) => [seen.method, seen.path, seen.tregToken, seen.authorization])).toEqual([
    ["POST", "/call/anyapi.x.search.posts", OWN_KEY, undefined],
    ["GET", "/catalog/endpoints/apollo.people.search", OWN_KEY, undefined],
    ["GET", "/call/apollo.people.search?q_organization_domains=dmzbot.example", OWN_KEY, undefined],
  ]);
  expect(calls[2].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
}, { ownKey: true }), 90_000);

// Two switches reach the same four tools: `xResearch` (who manages bots) and `toolsOff: ["research"]` (the owner too).
it("gives the research tools only with both switches on, and tells the bot and the card whichever is off", async () => withFixture(async (f) => {
  const seen: Record<string, { tools: string[]; bytes: number; told: boolean; card: unknown }> = {};
  for (const [name, patch] of Object.entries({
    "on, on": {}, "on, off": { toolsOff: ["research"] }, "off, on": { xResearch: false }, "off, off": { xResearch: false, toolsOff: ["research"] },
  })) {
    const bot = await f.newBot(name);
    if (Object.keys(patch).length) await f.api("/api/bots/" + bot.id, patch, "PATCH");
    const { listed } = await f.turn(bot, []);
    const row = (await f.api(`/api/bots/${bot.id}/capabilities`, undefined, "GET")).capabilities.find((one: any) => one.id === "research");
    seen[name] = { tools: listed.map((tool: any) => tool.name).filter((tool: string) => RESEARCH_TOOLS.includes(tool)), bytes: Buffer.byteLength(JSON.stringify(listed)),
      told: /Turned off for you: Research\b/.test(f.engineLaunch()), card: row && { on: row.on, tokens: row.tokens } };
  }
  expect(Object.fromEntries(Object.entries(seen).map(([name, { tools, told }]) => [name, [tools.length, told]]))).toEqual({
    "on, on": [4, false], "on, off": [0, true], "off, on": [0, true], "off, off": [0, true],
  });
  expect(Object.values(seen).map(({ card }) => (card as { on: boolean }).on)).toEqual([true, false, false, false]);
  expect(new Set(Object.values(seen).map(({ card }) => (card as { tokens: number }).tokens)).size, "the same weight, on or off").toBe(1);
  expect(seen["on, off"]!.bytes).toBe(seen["off, on"]!.bytes);
  expect(seen["on, on"]!.bytes).toBeGreaterThan(seen["on, off"]!.bytes);
}, { ownKey: true }), 120_000);

it("stops spending at the next message of an open conversation, whichever switch goes off", async () => withFixture(async (f) => {
  const paid = () => f.seen.filter((one: Seen) => one.path.startsWith("/call/")).length;
  const bot = await f.newBot("Open conversation");
  await f.turn(bot, [SEARCH]);
  expect(paid()).toBe(1);
  await f.api("/api/bots/" + bot.id, { toolsOff: ["research"] }, "PATCH");
  expect((await f.turn(bot, [])).tools).not.toContain("x_search");
  expect(paid()).toBe(1);
  await f.api("/api/bots/" + bot.id, { toolsOff: [] }, "PATCH");
  expect((await f.turn(bot, [SEARCH])).tools, "and is back the same way").toContain("x_search");
  expect(paid()).toBe(2);
  await f.api("/api/bots/" + bot.id, { xResearch: false }, "PATCH");
  expect((await f.turn(bot, [])).tools).not.toContain("x_search");
  expect(paid()).toBe(2);
}, { ownKey: true }), 90_000);
