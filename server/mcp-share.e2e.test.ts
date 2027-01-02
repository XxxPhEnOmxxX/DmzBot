// Releasing by conversation on a real server with the fake engine: the turn's mcp_server call shows a card, and only the
// person's answer in their browser session releases the server or opens the internal address.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

it("releases a server and opens an address only after the person answers their cards", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "dmz-mcp-share-"));
  const gate = join(scratch, "finish");
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
  const api = async (method: string, path: string, body?: unknown, expected = 200, token?: string) => {
    const response = await fixtureFetch(fixture.info.url + path, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, fixture.auth!);
    const result = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(result).slice(0, 400)}`).toBe(expected);
    return result;
  };
  const dump = () => { try { return JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")); } catch { return null; } };
  try {
    await api("POST", "/api/mcp/servers", { name: "notes", command: process.execPath, args: ["--version"] }, 201);
    const iris = (await api("POST", "/api/bots", withOnly({ name: "Iris" }, "setup"), 201)).bot;
    const marketing = (await api("POST", "/api/bots", withOnly({ name: "Marketing" }, "setup"), 201)).bot;
    const sales = (await api("POST", "/api/org/units", { name: "Sales" })).unit.id as string;
    await api("POST", `/api/bots/${iris.id}/messages`, { threadId: iris.threadId, text: "Share the notes server", sendId: "mcp-share-e2e-send-001" }, 202);
    let first: any;
    await expect.poll(() => { first = dump(); return JSON.stringify(first?.prompt ?? "").includes("Share the notes server"); }, { timeout: 20_000 }).toBe(true);
    const token: string = first.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const tool = (body: Record<string, unknown>, status: number) => api("POST", "/api/internal/mcp-servers", body, status, token);

    const listed = (await tool({ action: "list" }, 200)).text as string;
    expect(listed).toContain('"releasedTo":[]');
    expect(listed).toContain('bots ["group:<name>"]. Groups: Sales');
    // Released to every bot and left out by one: neither the list nor a release says that one has it.
    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "all" });
    await api("PATCH", `/api/bots/${marketing.id}`, { mcpServers: [] });
    expect((await tool({ action: "list" }, 200)).text).toContain('"releasedTo":["all"],"except":["Marketing"]');
    expect((await tool({ action: "release", name: "notes", bots: ["Marketing"] }, 200)).text).toBe("Nothing changed: notes is already released there. It is left out by Marketing, so its tools don't reach that bot.");
    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "none" });
    await tool({ action: "release", name: "notes", bots: ["Iris", "group:Sales"] }, 202);
    await tool({ action: "release_address", address: "http://10.20.30.40:8000" }, 202);
    expect((await api("GET", "/api/resource-grants")).grants).toEqual({});
    expect((await api("GET", "/api/agent-addresses")).entries).toEqual([]);

    writeFileSync(gate, "");
    await expect.poll(async () => (await api("GET", "/api/bots")).bots.every((bot: any) => !bot.busy), { timeout: 20_000 }).toBe(true);
    const cards = (await api("GET", `/api/threads/${iris.threadId}/messages`)).messages.filter((message: any) => message.card?.mcpRequest);
    expect(cards.map((message: any) => message.card.title)).toEqual(["Release notes?", "Open http://10.20.30.40:8000 to MCP servers?"]);
    for (const { card } of cards) {
      expect(await api("POST", `/api/threads/${iris.threadId}/respond`, { requestId: card.requestId, behavior: "allow" })).toMatchObject({ result: { state: "applied" } });
      await expect.poll(async () => (await api("GET", "/api/bots")).bots.every((bot: any) => !bot.busy), { timeout: 20_000 }).toBe(true);
    }
    expect((await api("GET", "/api/resource-grants")).grants).toEqual({ "mcp:notes": { all: false, bots: [iris.id], groups: [sales], through: [] } });
    // The bot the release names has it; the one beside it does not.
    const has = async (botId: string) => (await api("GET", `/api/bots/${botId}/resources`)).mcp.map((server: any) => server.released);
    expect([await has(iris.id), await has(marketing.id)]).toEqual([[true], [false]]);
    expect((await api("GET", "/api/agent-addresses")).entries).toEqual([{ use: "mcp", address: "http://10.20.30.40:8000", addresses: ["10.20.30.40"] }]);
  } finally {
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 120_000);
