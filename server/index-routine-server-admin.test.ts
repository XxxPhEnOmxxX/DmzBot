// Server mode (2026-12-17-21): a routine's turn acts for its author, so an author who holds connectors.manage still has
// the bot change the company's MCP servers from it, and lends no connection of their own.
import { rmSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { api, BASE, fakeClaudeDump, mintTestCapability, serverFetch, useIndexServer } from "./testing/index-fixture.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

describe("a routine's turn in server mode", () => {
  useIndexServer();

  it("changes a company server for its author with the permission, and not once it has stopped", async () => {
    const bot = (await api("POST", "/api/bots", withOnly({
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, requireAvailableModel: true,
    }, "setup"))).body.bot;
    const routine = (await api("POST", "/api/routines", {
      name: "Servers", prompt: "Add the docs server", botId: bot.id, runOn: "computer", enabled: false,
      schedule: { type: "daily", time: "10:00", weekdays: [1] },
    })).body.routine;
    let runId = "";
    try {
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("PUT", `/api/automations/${routine.id}/mandate`, { classes: ["write"], native: "refused", outside: "refuse" })).status).toBe(200);
      runId = (await api("POST", `/api/routines/${routine.id}/run`)).body.run.id;
      let threadId = "";
      await expect.poll(async () => {
        const run = (await api("GET", "/api/routines")).body.runs.find((one: { id: string }) => one.id === runId);
        threadId = run?.threadId ?? "";
        return run?.status;
      }, { timeout: 10_000 }).toBe("running");
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots.find((one: { id: string }) => one.id === bot.id)?.busy, { timeout: 10_000 }).toBe(true);
      const token = await mintTestCapability(BASE, bot.id, threadId);
      const add = (name: string) => serverFetch("/api/internal/mcp-servers", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ action: "add", name, command: "npx" }),
      });
      const added = await add("fromroutine");
      expect(added.status, await added.clone().text()).toBe(201);

      expect((await api("POST", `/api/routine-runs/${runId}/cancel`)).status).toBe(200);
      expect((await add("afterstop")).status).toBeGreaterThanOrEqual(401);
      const names = (await api("GET", "/api/mcp/servers")).body.servers.map((one: { name: string }) => one.name);
      expect(names).toContain("fromroutine");
      expect(names).not.toContain("afterstop");
    } finally {
      if (runId) await api("POST", `/api/routine-runs/${runId}/cancel`).catch(() => undefined);
      await api("DELETE", "/api/mcp/servers/fromroutine").catch(() => undefined);
      await api("DELETE", `/api/routines/${routine.id}`).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
    }
  });
});
