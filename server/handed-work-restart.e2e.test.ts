// Work an automation handed on to another bot, when the server restarts before it ends: a real server with a fake engine.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { readHandoffs } from "./testing/handoff-rows.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 90_000, interval: 150 };
type Answer = { status: number; body: Record<string, any> };
let folder: string, server: IdentityServer, ana: string;
const at = (name: string) => join(folder, name);
const tokenNow = (): string => (JSON.parse(readFileSync(server.dumpPath, "utf8")) as any).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
const asTurn = async (token: string, path: string, body: object): Promise<Answer> => {
  const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: answer.status, body: await answer.json() as Record<string, any> };
};
const add = (token: string, name: string) => asTurn(token, "mcp-servers", { action: "add", name, url: `https://${name}.example/mcp` });
const turnWith = async (mark: string): Promise<string> => {
  await vi.waitFor(async () => { expect(readFileSync(server.dumpPath, "utf8")).toContain(mark); expect((await asTurn(tokenNow(), "mcp-servers", { action: "list" })).status).not.toBe(401); }, WAIT);
  return tokenNow();
};
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-handed-"));
  const held = { name: "Bash", input: { command: "sleep" }, hold: true };
  // The release lets both go: the many of the second bot keep it at work after the first one ended.
  writeFileSync(at("calls.json"), JSON.stringify({ "hold-child": Array(20).fill(held), "hold-parent": [held] }));
  server = await startIdentityServer({ FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release") });
  server.ownerCookie();
  ana = server.cookieFor(["bots.create", "connectors.manage", "bots.manage", "bots.trust", "routines.create", "webhooks.create"]);
}, 240_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

/** CURRENT BEHAVIOUR, and a finding (ledger of 2026-12-27-97): only a routine is kept with the work it hands on, so that of
 * a webhook comes back as nobody's. What its author authorised is then refused, and they are not told. */
it.each([["routine", 201], ["webhook", 403]] as const)("handed on by a %s, does after the restart what it did before: %i", async (kind, after) => {
  rmSync(at("release"), { force: true });
  const make = async (name: string) => (await server.answer("POST", "/api/bots", ana, {}, { name })).body.bot as { id: string; threadId: string };
  const chief = await make(`Chief ${kind}`), peer = await make(`Peer ${kind}`), hook = kind === "webhook";
  const made = await server.answer("POST", hook ? "/api/webhooks" : "/api/routines", ana, {}, {
    name: "Orders", prompt: `hold-parent-${kind}`, botId: chief.id, ...(hook ? {} : { schedule: { type: "interval", everyMinutes: 1440, anchorAt: Date.now() + 86_400_000 } }),
  });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  const { id } = (made.body.webhook ?? made.body.routine) as { id: string };
  expect((await server.answer("PUT", `/api/automations/${id}/mandate`, ana, {}, { classes: ["write"], native: "refused", outside: "refuse" })).status).toBe(200);
  expect((await server.answer("POST", hook ? `/api/webhooks/${id}/test` : `/api/routines/${id}/run`, ana, {}, {})).status).toBeLessThan(300);

  const first = await turnWith(`hold-parent-${kind}`), sent = await asTurn(first, "coordinate-bots", { botIds: [peer.id], message: `hold-child-${kind}` });
  const { requestId, threadId } = sent.body.receipts[0];
  expect((await add(await turnWith(`hold-child-${kind}`), `before-${kind}`)).status).toBe(201);
  // With its turn cut too, the first bot may come back first, and its work then has its author again.
  writeFileSync(at("release"), "");
  await vi.waitFor(async () => { expect((await asTurn(first, "mcp-servers", { action: "list" })).status).toBe(401); }, WAIT);
  rmSync(at("release"), { force: true });
  rmSync(server.dumpPath, { force: true });
  await server.restart();
  expect((await add(await turnWith(`hold-child-${kind}`), `after-${kind}`)).status).toBe(after);

  writeFileSync(at("release"), "");
  await vi.waitFor(() => { expect(readHandoffs(dirname(server.dumpPath)).find((row) => row.id === requestId)?.status).toBe("completed"); }, WAIT);
  const lines = async (thread: string) => JSON.stringify((await server.answer("GET", `/api/threads/${thread}/messages?limit=100`, ana)).body.messages);
  expect((await lines(threadId)).includes("chat.notice.agentPermission"), "a line where the other bot works").toBe(hook);
  const own = ((await server.answer("GET", "/api/bots", ana)).body.bots as { defaultBot?: object; threadId: string }[]).find((bot) => bot.defaultBot)!;
  expect(await lines(own.threadId), "nothing to its author").not.toMatch(/connectors\.manage|not authorised/);
}, 400_000);
