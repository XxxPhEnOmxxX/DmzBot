// A bot saved on the Local VM or This computer, places no server has, is given exactly the turn of a bot set to the
// built-in browser when that is on. When it is off, it is given that of a bot with no computer set to the cloud:
// its connected browser is not available, which is not the person's Off. Prompt, preview, tools and note.
import { rmSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";

import { api, fakeClaudeDump, readJsonFileWhenReady, useIndexServer } from "./testing/index-fixture.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

useIndexServer();
afterAll(async () => { await api("PATCH", "/api/config", { features: { browser: false } }).catch(() => undefined); });

type Dump = { systemPrompt: unknown; mcpConfig: { mcpServers: Record<string, { env?: Record<string, string> }> } };

/** What one turn was given, with the values every turn has its own of taken out. */
async function turnOf(botId: string, computer: string) {
  expect((await api("PATCH", `/api/bots/${botId}`, { computer })).status, `save ${computer}`).toBe(200);
  const task = (await api("POST", `/api/bots/${botId}/tasks`)).body.task as { threadId: string };
  rmSync(fakeClaudeDump, { force: true });
  expect((await api("POST", `/api/bots/${botId}/messages`, { text: "Open the site and tell me its title.", threadId: task.threadId })).status).toBe(202);
  const dump = await readJsonFileWhenReady<Dump>(fakeClaudeDump, 15_000);
  const preview = (await api("GET", `/api/bots/${botId}/system-prompt`)).body.sections as { id: string; text: string }[];
  await api("POST", `/api/bots/${botId}/interrupt`, { threadId: task.threadId });
  await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots.find((one: { id: string }) => one.id === botId)?.busy, { timeout: 10_000 }).toBeFalsy();
  const servers = Object.fromEntries(Object.entries(dump.mcpConfig.mcpServers).map(([name, server]) => [name, Object.fromEntries(
    Object.entries(server.env ?? {}).filter(([key]) => !/TOKEN|THREAD|SESSION|URL|PORT|DIR|PATH|HOME|GENERATION/.test(key)))]));
  const own = (value: unknown) => JSON.stringify(value).replaceAll(task.threadId, "<thread>");
  return { systemPrompt: own(dump.systemPrompt), preview: own(preview.map(({ id, text }) => ({ id, text }))), servers: own(servers) };
}

describe("a bot saved on a place no server has", () => {
  it.each([true, false])("gets the turn of its effective place, built-in browser on: %s", async (browserOn) => {
    expect((await api("PATCH", "/api/config", { features: { browser: browserOn } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots", withOnly({ name: browserOn ? "Retired on" : "Retired off" }, "browser", "computer"))).body.bot as { id: string; connections?: string[] };
    // The retired places were computers: without one connected, a saved one is also told that no computer is connected.
    expect(bot.connections).toEqual(["browser", "computer"]);
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).status).toBe(200);
      const effective = await turnOf(bot.id, browserOn ? "browser" : "cloud");
      const other = await turnOf(bot.id, browserOn ? "off" : "browser");
      for (const saved of ["local", "vm"]) expect(await turnOf(bot.id, saved), saved).toEqual(effective);
      expect(effective).not.toEqual(other);
      if (!browserOn) for (const text of [effective.systemPrompt, effective.preview]) expect(text).toContain("connected to you but is not available this turn");
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
    }
  }, 120_000);

  // What a team file, an older script or saved defaults still send: taken as written, and given no computer.
  it("keeps taking it as written, from a new bot, saved defaults and a conversation's own place", async () => {
    const made: string[] = [];
    const create = async (body: object) => {
      const reply = await api("POST", "/api/bots", body);
      expect(reply.status, JSON.stringify(reply.body)).toBe(201);
      made.push(reply.body.bot.id as string);
      return reply.body.bot as { id: string; computer?: string; threadId: string };
    };
    try {
      expect((await create({ settings: { computer: "local", approvalMode: "auto" } })).computer).toBe("local");
      expect((await api("PATCH", "/api/config", { newBotDefaults: { profile: { computer: "vm" } } })).status).toBe(200);
      const bot = await create({});
      expect(bot.computer).toBe("vm");
      const pinned = await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "local" });
      expect(pinned.status, JSON.stringify(pinned.body)).toBe(200);
    } finally {
      await api("PATCH", "/api/config", { newBotDefaults: {} }).catch(() => undefined);
      for (const id of made) await api("DELETE", `/api/bots/${id}`).catch(() => undefined);
    }
  });

  it("moves a conversation of a bot saved on This computer to Auto with no warning, on one or on all", async () => {
    const bot = (await api("POST", "/api/bots", withOnly({ name: "Retired auto", settings: { computer: "local", approvalMode: "ask" } }, "browser"))).body.bot as { id: string; threadId: string };
    try {
      const other = (await api("POST", `/api/bots/${bot.id}/tasks`)).body.task as { threadId: string };
      const one = await api("PATCH", `/api/bots/${bot.id}/tasks/${other.threadId}`, { approvalMode: "auto" });
      expect(one.status, JSON.stringify(one.body)).toBe(200);
      const all = await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "auto", applyToAllThreads: true });
      expect(all.status, JSON.stringify(all.body)).toBe(200);
      const again = await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { refreshPermissions: true });
      expect(again.status, JSON.stringify(again.body)).toBe(200);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
    }
  });
});
