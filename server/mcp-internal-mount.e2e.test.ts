// A company MCP server on an internal address, on a real server with the fake engine and no box: a turn mounts it only
// while that exact address is released (ADR 0025), and otherwise the bot is told where to release it.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureApi } from "./testing/fixture-fetch.ts";

it("leaves an unreleased internal MCP server out of a turn and says where to release it", async () => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "happy" });
  try {
    const owner = fixtureApi(fixture.info.url, fixture.auth!);
    const api = async (method: string, path: string, body?: unknown, status = 200) => {
      const answer = await owner(method, path, body);
      expect({ path, status: answer.status }).toEqual({ path, status });
      return answer.body as any;
    };
    const control = (args: string[]) => runControlDmz(args, { env: fixture.auth!.env }) as Promise<any>;
    // Nothing needs to listen: what is under test is what the engine is started with.
    const address = "http://127.0.0.1:9";
    await api("POST", "/api/mcp/servers", { name: "inside", url: `${address}/mcp` }, 201);
    await api("PATCH", "/api/mcp/servers/inside", { enabled: true });
    await api("PUT", "/api/resource-grants/mcp/inside", { scope: "all" });
    const { bot } = await control(["new-bot", "--name", "Scout"]);
    const turn = async () => {
      rmSync(fixture.fixtureDumpPath, { force: true });
      await control(["send", "--bot", bot.id, "--text", "Reply briefly."]);
      await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 30_000 }).toBe(true);
      const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { systemPrompt?: string; mcpConfig: { mcpServers: Record<string, unknown> } };
      expect((await control(["wait", "--bot", bot.id, "--timeout", "30"])).status).toBe("settled");
      return { mounted: "inside" in dump.mcpConfig.mcpServers, prompt: dump.systemPrompt ?? "" };
    };

    const closed = await turn();
    expect(closed.mounted).toBe(false);
    expect(closed.prompt).toContain("Released internal addresses");

    await api("POST", "/api/agent-addresses", { use: "mcp", address });
    const open = await turn();
    expect(open.mounted).toBe(true);
    expect(open.prompt).not.toContain("Released internal addresses");
  } finally {
    await fixture.close?.();
  }
}, 120_000);
