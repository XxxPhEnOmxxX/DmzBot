// Who edits a bot without managing connections may write any app or MCP server into it. What the company released is
// asked again when it is used (ADR 0025): written and not released, it reaches nothing. Loopback Composio, fake engine.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startFakeConnectedApps } from "../testing/fake-connected-apps.ts";
import { startIdentityServer } from "../testing/identity-server.ts";

/** The least an MCP server says, so that its health check lets it into a turn. */
const ANSWERS = `require("readline").createInterface({ input: process.stdin }).on("line", (line) => { const { id, method } = JSON.parse(line); if (id !== undefined) console.log(JSON.stringify({ jsonrpc: "2.0", id, result: method === "initialize" ? { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "planilhas", version: "1" } } : { tools: [] } })); });`;

it("reaches no app and no MCP server that its editor wrote into the bot and nobody released", async () => {
  const apps = await startFakeConnectedApps();
  apps.connected.slack = true;
  const gate = join(mkdtempSync(join(tmpdir(), "dmz-unreleased-")), "finish");
  const server = await startIdentityServer({ ...apps.env, FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }, { mcpServers: { planilhas: { command: process.execPath, args: ["-e", ANSWERS], enabled: true } } });
  try {
    const owner = server.ownerCookie(), editor = server.cookieFor(["bots.create"]);
    const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
      const answer = await server.answer(method, path, cookie, {}, body);
      expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
      return answer.body as any;
    };
    const { bot } = await ok(editor, "POST", "/api/bots", { name: "Ampliado" });
    await ok(editor, "PATCH", `/api/bots/${bot.id}`, { composio: true, connectorTools: { slack: { tools: "*" } }, connectorScopes: { apps: { slack: "write" } }, mcpServers: ["planilhas"] });
    const saved = (await ok(editor, "GET", "/api/bots")).bots.find((one: { id: string }) => one.id === bot.id);
    expect(saved).toMatchObject({ connectorScopes: { apps: { slack: "write" } }, mcpServers: ["planilhas"] });
    expect((await server.answer("PUT", "/api/resource-grants/app/slack", editor, {}, { scope: "bots", bots: [bot.id] })).status).toBe(403);

    await ok(editor, "POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Leia os canais", sendId: "unreleased-e2e-0001" });
    const mounted = () => { try { return JSON.parse(readFileSync(server.dumpPath, "utf8")).mcpConfig?.mcpServers as Record<string, { env: Record<string, string> }> | undefined; } catch { return undefined; } };
    await expect.poll(() => Boolean(mounted()?.composio), { timeout: 30_000 }).toBe(true);
    expect(Object.keys(mounted()!)).not.toContain("planilhas");
    const { env } = mounted()!.composio!;
    expect(Object.keys(JSON.parse(env.DMZ_CONNECTOR_ALLOWED_TOOLS!))).not.toContain("slack");
    let id = 0;
    const call = async (slug: string, account?: string) => {
      const answer = await (await fetch(env.DMZ_CONNECTOR_UPSTREAM_URL!, {
        method: "POST", headers: { "content-type": "application/json", accept: "application/json", ...JSON.parse(env.DMZ_CONNECTOR_UPSTREAM_HEADERS!) },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: slug, arguments: {}, ...(account ? { account } : {}) }] } } }),
      })).json() as any;
      return { refused: answer.result?.isError === true || Boolean(answer.error), text: String(answer.result?.content?.[0]?.text ?? answer.error?.message ?? "") };
    };
    for (const slug of ["SLACK_LIST_CHANNELS", "SLACK_SEND_MESSAGE", "COMPOSIO_PROXY_EXECUTE"]) {
      const answer = await call(slug);
      expect(answer, slug).toMatchObject({ refused: true });
      if (slug.startsWith("SLACK")) expect(answer.text).toContain("isn't released");
    }
    expect(apps.calls).toEqual([]);

    // The same server is mounted in a bot it was released to, so what left it out above was the release.
    const { bot: other } = await ok(editor, "POST", "/api/bots", { name: "Liberado" });
    await ok(editor, "PATCH", `/api/bots/${other.id}`, { mcpServers: ["planilhas"] });
    await ok(owner, "PUT", "/api/resource-grants/mcp/planilhas", { scope: "bots", bots: [other.id] });
    await ok(editor, "POST", `/api/bots/${other.id}/messages`, { threadId: other.threadId, text: "Leia a planilha", sendId: "unreleased-e2e-0002" });
    await expect.poll(() => Object.keys(mounted() ?? {}), { timeout: 30_000 }).toContain("planilhas");

    // The same call goes through once an administrator releases it, so the refusal above was the release's.
    await ok(owner, "PUT", "/api/resource-grants/app/slack", { scope: "bots", bots: [bot.id] });
    expect(await call("SLACK_LIST_CHANNELS")).toMatchObject({ refused: false });
    expect(apps.calls.map((one) => one.tool)).toEqual(["SLACK_LIST_CHANNELS"]);
    // The release opens nothing the bot's own limit closes, and the editor does not lift the one who manages put (A18).
    await ok(owner, "PATCH", `/api/bots/${bot.id}`, { connectorScopes: { apps: {} } });
    expect(await call("SLACK_LIST_CHANNELS")).toMatchObject({ refused: true });
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, editor, {}, { connectorScopes: null })).status).toBe(403);
    expect(await call("SLACK_LIST_CHANNELS")).toMatchObject({ refused: true });
    await ok(owner, "PATCH", `/api/bots/${bot.id}`, { connectorScopes: null });
    expect(await call("SLACK_LIST_CHANNELS")).toMatchObject({ refused: false });

    // An app nobody remembers the accounts of comes back from the Studio in none, and is used in the one picked after.
    await ok(owner, "PATCH", `/api/bots/${bot.id}`, { connectorScopes: { apps: {} } });
    const operations = [{ op: "set_bot_app", bot: bot.id, app: "slack", blocked: false }];
    const seen = await ok(owner, "POST", "/api/studio/preview", { operations });
    await ok(owner, "POST", "/api/studio/apply", { operations, mark: seen.mark });
    const scopes = async () => (await ok(owner, "GET", "/api/bots")).bots.find((one: { id: string }) => one.id === bot.id).connectorScopes;
    expect(await scopes()).toEqual({ apps: { slack: "read" }, accounts: { slack: [] } });
    const before = apps.calls.length;
    for (const account of [undefined, "ca_loja"]) expect(await call("SLACK_LIST_CHANNELS", account), String(account)).toMatchObject({ refused: true });
    expect(apps.calls).toHaveLength(before);
    await ok(owner, "PATCH", `/api/bots/${bot.id}`, { connectorScopes: { apps: { slack: "read" }, accounts: { slack: ["ca_loja"] } } });
    expect(await call("SLACK_LIST_CHANNELS", "ca_loja")).toMatchObject({ refused: false });
  } finally {
    writeFileSync(gate, "");
    await server.stop();
    await apps.close();
    await removeTempDir(dirname(gate));
  }
}, 120_000);
