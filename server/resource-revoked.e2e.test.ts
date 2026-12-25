// The spec's example with nobody watching, on a real server: a server is taken from a bot and its automations say so in
// Automations, with no card and no wait.
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureApi } from "./testing/fixture-fetch.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));

it("tells each automation of the bot that its server was withdrawn, and again when it is removed, on one line", async () => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "happy" });
  try {
    const owner = fixtureApi(fixture.info.url, fixture.auth!);
    const api = async (method: string, path: string, body?: unknown, status = 200) => {
      const answer = await owner(method, path, body);
      expect({ path, status: answer.status }).toEqual({ path, status });
      return answer.body as any;
    };
    const control = (args: string[]) => runControlDmz(args, { env: fixture.auth!.env }) as Promise<any>;
    await api("POST", "/api/mcp/servers", { name: "finance", command: process.execPath, args: ["--experimental-strip-types", FAKE_MCP] }, 201);
    const { bot } = await control(["new-bot", "--name", "Billing"]);
    const hook = (await api("POST", "/api/webhooks", { name: "Invoices", prompt: "Reply briefly.", botId: bot.id }, 201)).webhook;
    const events = async () => (await api("GET", `/api/automations/${hook.id}/activity`)).events
      .filter((event: any) => event.type === "resource-revoked").map((event: any) => [event.source, event.reason, event.count, event.needsAttention]);

    await api("PUT", "/api/resource-grants/mcp/finance", { scope: "all" });
    expect(await events()).toEqual([]);
    await api("PUT", "/api/resource-grants/mcp/finance", { scope: "none" });
    expect(await events()).toEqual([["mcp:finance", "release-withdrawn", 1, true]]);
    expect((await api("GET", "/api/automations/activity")).automations).toEqual({});

    await api("PUT", "/api/resource-grants/mcp/finance", { scope: "bots", bots: [bot.id] });
    await api("DELETE", "/api/mcp/servers/finance");
    expect(await events()).toEqual([["mcp:finance", "resource-removed", 2, true]]);
  } finally {
    await fixture.close();
  }
}, 180_000);
