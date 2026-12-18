// A person's own DmzBot on a server reaches the place's bots the person may chat with, from a chat private to them and
// at their own request (2026-12-17-21: the reach never worked with the people's keys of a server before). On a real
// server, with a fake engine that holds its turn open, so the turn's own bearer can be used.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; defaultBot?: { person?: string } };

describe("a person's own DmzBot reaching the place's bots", () => {
  let server: IdentityServer;
  let owner: string, ana: string, bia: string;
  let desk: Bot, archive: Bot, anasOwn: Bot, room: string;
  const dir = mkdtempSync(join(tmpdir(), "dmz-own-reach-"));
  const gate = join(dir, "finish");
  // One dump per engine process: a later launch (the hand-off's own turn, a Chief's) never overwrites the one looked for.
  const dump = join(dir, "spawn.json");
  const dumps = () => readdirSync(dir).filter((name) => name.startsWith("spawn.json.")).map((name) => join(dir, name))
    .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).map((file) => readFileSync(file, "utf8"));
  const clearDumps = () => { for (const name of readdirSync(dir)) if (name.startsWith("spawn.json.")) rmSync(join(dir, name), { force: true }); };

  const ok = async (cookie: string, method: string, path: string, body: unknown = {}) => {
    const answer = await server.answer(method, path, cookie, {}, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const dmzBot = async (cookie: string) => ((await ok(cookie, "GET", "/api/bots")).bots as Bot[]).find((bot) => bot.defaultBot)!;
  const shared = async (name: string, level: "chat" | "view", more: Record<string, unknown> = {}) => {
    const bot = ((await ok(owner, "POST", "/api/bots", { name, visibility: "everyone", ...more })) as { bot: Bot }).bot;
    expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: level, people: {} })).status).toBe(200);
    return bot;
  };
  /** The person asks in their own DmzBot chat; the engine holds the turn, and its bearer is returned. */
  async function asks(cookie: string, text: string) {
    rmSync(gate, { force: true });
    clearDumps();
    const bot = await dmzBot(cookie);
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { threadId: bot.threadId, text, sendId: `send-${text.replaceAll(/\W/g, "-")}-0001` })).status).toBeLessThan(300);
    let env: Record<string, string> | undefined;
    await vi.waitFor(() => {
      const raw = dumps().findLast((one) => one.includes(text));
      expect(raw, `no engine was given "${text}"`).toBeDefined();
      const turn = JSON.parse(raw!) as { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } };
      expect(JSON.stringify(turn.prompt)).toContain(text);
      env = turn.mcpConfig.mcpServers.agents.env;
    }, { timeout: 40_000, interval: 100 });
    const hand = async (body: Record<string, unknown>) => {
      const res = await fetch(`${env!.DMZ_HARNESS_URL}/api/internal/coordinate-bots`, { method: "POST", headers: { authorization: `Bearer ${env!.DMZ_COMMS_TOKEN}`, "content-type": "application/json" },
        body: JSON.stringify({ message: "Produce the fixture report.", ...body }) });
      return { status: res.status, text: JSON.stringify(await res.json().catch(() => ({}))) };
    };
    return { hand, finish: () => writeFileSync(gate, "") };
  }

  beforeAll(async () => {
    server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
    owner = server.ownerCookie();
    const wrapper = join(dir, "claude-per-process.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    expect((await server.answer("PATCH", "/api/instances/claude", owner, {}, { cli: wrapper })).status).toBeLessThan(300);
    ana = server.cookieFor(["bots.manage", "bots.create"]);
    bia = server.cookieFor(["bots.manage", "bots.create"]);
    await dmzBot(ana);
    await dmzBot(bia);
    desk = await shared("Front desk", "chat");
    archive = await shared("Archive", "view");
    room = ((await ok(owner, "POST", "/api/groups", { name: "Team room", memberIds: [desk.id] })) as { group: { id: string } }).group.id;
    anasOwn = ((await ok(ana, "POST", "/api/bots", { name: "Ana's private helper" })) as { bot: Bot }).bot;
  }, 180_000);
  afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

  it("hands work at the person's own request to a bot they may chat with, and refuses, with today's words, one they only view and a room", async () => {
    const turn = await asks(ana, "Ask the front desk for the report");
    const refused = [await turn.hand({ botIds: [archive.id] }), await turn.hand({ botIds: [desk.id], groupId: room })];
    for (const one of refused) expect(one.status, one.text).toBeGreaterThanOrEqual(400);
    expect(refused[0]!.text).toMatch(/view only/);
    expect(refused[1]!.text).toMatch(/private chat/);
    const handed = await turn.hand({ botIds: [desk.id] });
    expect(handed.status, handed.text).toBeLessThan(300);
    turn.finish();
  }, 90_000);

  it("never reaches, through someone else's DmzBot, a bot that is only theirs", async () => {
    const turn = await asks(bia, "Ask Ana's helper for the report");
    const reached = await turn.hand({ botIds: [anasOwn.id] });
    expect(reached.status).toBeGreaterThanOrEqual(400);
    expect(reached.text).toMatch(/No bot with id/);
    expect(dumps().some((raw) => raw.includes("Ask Ana's helper for the report"))).toBe(true);
    turn.finish();
  }, 90_000);
});
