// A bot asks the person to sign in to an OAuth MCP server, on a server (ADR 0011): the Sign in card in the room, who may
// sign in to a server every bot shares, the provider's page and the turn that carries on by itself. The fake provider is on
// loopback, which server mode never reaches: the test's hook opens exactly its port (server/testing/loopback-fakes-hooks.mjs).
// The server is called "ledger", not "postiz": the hook keeps the real fetch for the managed Postiz connector, which refuses loopback.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { startFakePostiz, type FakePostiz } from "./testing/fake-postiz.ts";
import { releaseMcpServersIn } from "./testing/mcp-release.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

type Answer = { status: number; body: Record<string, any> };

/** A real server in server mode with the fake Claude engine held mid-turn until the gate opens, a stand-in OAuth provider,
 * and Iris's turn in a room that has added the provider's server and called sign_in. */
async function onSignInCard(run: (f: {
  owner: string; member: string; server: IdentityServer; provider: FakePostiz; serverUrl: string; iris: { id: string }; room: { id: string; threadId: string };
  call: (who: string, method: string, path: string, body?: unknown) => Promise<Answer>;
  dump: () => any; messages: () => Promise<any[]>; card: () => Promise<any>; endTurn: () => Promise<void>;
  page: (path: string, cookie: string) => Promise<{ status: number; text: string }>;
}) => Promise<void>) {
  const provider = await startFakePostiz();
  const scratch = mkdtempSync(join(tmpdir(), "dmz-mcp-sign-in-"));
  const gate = join(scratch, "finish");
  const server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("./testing/loopback-fakes-hooks.mjs", import.meta.url).href}`, DMZ_TEST_FAKE_PORTS: new URL(provider.url).port,
    // The server's own bot box, as personal-mcp.e2e.test.ts has it: a probe and a turn reach the server through its broker.
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_mcp-sign-in_0123456789abcdefABCDEFGH", DMZ_TEST_PERSONAL_BOX: "1",
    FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate,
  });
  const base = /dmzbot server on (http:\/\/127\.0\.0\.1:\d+)/u.exec(server.output())![1]!;
  const owner = server.ownerCookie(), member = server.cookieFor([]);
  const call = async (who: string, method: string, path: string, body?: unknown): Promise<Answer> => server.answer(method, path, who, {}, body);
  const expected = async (who: string, method: string, path: string, body: unknown, status: number) => {
    const answer = await call(who, method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBe(status);
    return answer.body;
  };
  /** A browser's GET through the proxy, read as text. */
  const page = (path: string, cookie: string) => new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = request(new URL(path, base), { headers: { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", cookie } }, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on("error", reject);
    req.end();
  });
  const dump = () => { try { return JSON.parse(readFileSync(server.dumpPath, "utf8")); } catch { return null; } };
  try {
    const iris = (await expected(owner, "POST", "/api/bots", withOnly({ name: "Iris", visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "setup"), 201)).bot;
    expect((await call(owner, "PUT", `/api/bots/${iris.id}/access`, { everyone: "chat", people: {} })).status).toBe(200);
    // A room: the card is in a conversation more than one person reads, so a member who may not sign in can still tap it.
    const room = (await expected(owner, "POST", "/api/groups", { name: "Postiz", memberIds: [iris.id] }, 201)).group;
    const messages = async () => (await call(owner, "GET", `/api/threads/${room.threadId}/messages`)).body.messages as any[];
    await expected(owner, "POST", `/api/groups/${room.id}/messages`, { threadId: room.threadId, text: "Connect Ledger", sendId: "mcp-sign-in-e2e-send-0001" }, 202);
    let first: any;
    await expect.poll(() => { first = dump(); return JSON.stringify(first?.prompt ?? "").includes("Connect Ledger"); }, { timeout: 30_000 }).toBe(true);
    const token: string = first.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const bearer = { authorization: `Bearer ${token}` };
    const serverUrl = `${provider.url}/mcp-oauth-dynamic`;
    server.database((db) => releaseMcpServersIn(db, ["ledger"]));
    const added = await server.answer("POST", "/api/internal/mcp-servers", undefined, bearer, { action: "add", name: "ledger", type: "http", url: serverUrl });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect(added.body.text).toContain("Test: needs sign-in. Call mcp_server with action sign_in and name ledger, then end your turn.");
    const asked = await server.answer("POST", "/api/internal/mcp-servers", undefined, bearer, { action: "sign_in", name: "ledger" });
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    expect(asked.body.text).toContain("End this turn and wait");
    let shown: any;
    const card = async () => {
      await expect.poll(async () => { shown = (await messages()).find((message) => message.kind === "connector"); return shown?.connector.source; }, { timeout: 30_000 }).toBe("mcp");
      return shown;
    };
    const endTurn = async () => {
      writeFileSync(gate, "");
      await expect.poll(async () => ((await call(owner, "GET", "/api/bots")).body.bots as any[]).find((bot) => bot.id === iris.id)?.busy, { timeout: 30_000 }).toBe(false);
    };
    await run({ owner, member, server, provider, serverUrl, iris, room, call, dump, messages, card, endTurn, page });
  } finally {
    writeFileSync(gate, "");
    await server.stop();
    await provider.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}

it("a bot adds an OAuth server and asks the person to sign in; they sign in on the provider's page and the bot carries on by itself with the server's tools", () => onSignInCard(async ({ owner, member, provider, serverUrl, iris, room, call, dump, messages, card, endTurn, page }) => {
  await endTurn();
  const shown = await card();
  expect(shown.connector).toMatchObject({ slug: "ledger", label: "Ledger", status: "required" });
  expect(shown.text).toBe("Ledger's MCP server needs a sign-in. Open this conversation in DmzBot to sign in.");

  // Whoever reads the room may tap the card, and only an admin of this server may sign in to a server every bot shares.
  const cardPath = `/api/bots/${iris.id}/connector-cards/${shown.id}`;
  const refused = await call(member, "POST", `${cardPath}/authorize`, { threadId: room.threadId });
  expect({ status: refused.status, body: refused.body }).toEqual({ status: 409, body: { error: "Only an admin of this installation can sign in to Ledger." } });
  expect(provider.counts.register).toBe(0);

  const started = await call(owner, "POST", `${cardPath}/authorize`, { threadId: room.threadId });
  expect(started.status, JSON.stringify(started.body)).toBe(200);
  const link = String(started.body.url);
  expect((await call(owner, "GET", `${cardPath}/status?threadId=${room.threadId}`)).body).toEqual({ connected: false, pending: true, status: "authorizing" });
  // The provider approves at once and sends the browser back to this server's public address.
  const returned = new URL((await fetch(link, { redirect: "manual" })).headers.get("location")!);
  expect(returned.origin).toBe("https://dmz.example.test");
  const landed = await page(returned.pathname + returned.search, owner);
  expect(landed.status, landed.text).toBe(200);
  expect(landed.text).toBe("Signed in. You can close this tab and return to DmzBot.");

  let resumed: any;
  await expect.poll(() => { resumed = dump(); return JSON.stringify(resumed?.prompt ?? "").includes("the person signed in to ledger"); }, { timeout: 30_000 }).toBe(true);
  // The engine reaches the server through the server's own broker, which holds the sign-in: its config carries no token.
  const mounted = resumed.mcpConfig.mcpServers.ledger;
  expect(mounted, "the resumed turn has the server").toMatchObject({ type: "http" });
  expect(mounted.url).not.toBe(serverUrl);
  expect(JSON.stringify(resumed.mcpConfig)).not.toContain(provider.issued[0]);
  const before = provider.authorizations.length;
  const listed = await fetch(mounted.url, {
    method: "POST", headers: { ...mounted.headers, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
  expect(listed.status, await listed.clone().text()).toBe(200);
  expect(provider.authorizations.slice(before), "the server was reached signed in").toContain(`Bearer ${provider.issued[0]}`);
  await expect.poll(async () => (await messages()).find((message) => message.id === shown.id)?.connector, { timeout: 30_000 })
    .toMatchObject({ status: "connected", resumed: true });
  const transcript = JSON.stringify(await messages());
  expect(transcript).not.toContain(link);
  expect(transcript).not.toContain(new URL(link).searchParams.get("state"));
}), 180_000);

it("Not now tapped while the bot's turn is still running reaches the bot once the turn parks", () => onSignInCard(async ({ owner, iris, room, call, dump, messages, card, endTurn }) => {
  const shown = await card();
  expect((await call(owner, "POST", `/api/bots/${iris.id}/connector-cards/${shown.id}/dismiss`, { threadId: room.threadId })).status).toBe(200);
  await endTurn();
  let resumed: any;
  await expect.poll(() => { resumed = dump(); return JSON.stringify(resumed?.prompt ?? "").includes("The person didn't sign in. The server stays on but signed out."); }, { timeout: 30_000 }).toBe(true);
  await expect.poll(async () => (await messages()).find((message) => message.id === shown.id)?.connector, { timeout: 30_000 })
    .toMatchObject({ dismissed: true, resumed: true });
}), 180_000);
