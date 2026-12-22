import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";

import { launchVerificationServer } from "../../scripts/control-dmz.ts";
import { fixtureFetch } from "../testing/fixture-fetch.ts";
import { readRegistry } from "../testing/registry.ts";
import { seedFixturePerson } from "../testing/server-fixture.ts";

const ENGINES = ["claude", "codex", "pi"] as const;
const fake = (name: string) => fileURLToPath(new URL(`../testing/${name}`, import.meta.url));

function put(path: string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "{}");
  return path;
}

/** The processes working in `folder`, as Linux tells them. */
const workingIn = (folder: string) => readdirSync("/proc").filter((pid) => {
  try { return /^\d+$/.test(pid) && readlinkSync(`/proc/${pid}/cwd`).startsWith(folder); } catch { return false; }
});

it.skipIf(process.platform !== "linux")("deleting a conversation ends its idle engine and removes its installs, tool results and Claude session, and nothing of anyone else's", async () => {
  // Claude's fake keeps a session file as Claude Code does. Codex's names its sessions by something Codex does not, so
  // its files are delete-leftovers.test.ts's to prove; Pi's only names a file it never writes.
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_HOME_FILES: "1" }, undefined, undefined, undefined, undefined, [], undefined, undefined, (config, dataDir) => {
    config.instances.codex = { driver: "codex", displayName: "Codex", config: { cli: fake("fake-codex-app-server.ts"), fullAuto: true } };
    config.instances.pi = { driver: "piAgent", displayName: "Pi", config: { cli: fake("fake-pi-cli.ts"), fullAuto: true } };
    writeFileSync(join(dirname(put(join(dataDir, ".claude", "x"))), ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fixture-token-not-a-credential" } }));
  });
  try {
    const { dataDir, url } = fixture.info;
    const api = async (method: string, path: string, body?: unknown, as: { cookie: string } = fixture.auth!) => {
      const response = await fixtureFetch(`${url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, as);
      expect(response.ok, `${method} ${path}: ${response.status}`).toBe(true);
      return response.json() as Promise<any>;
    };
    const ana = seedFixturePerson(dataDir, url, { profile: "member" });
    const folder = (botId: string, threadId: string) => join(dataDir, "task-workspaces", botId, threadId);
    const there = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).map(([name, path]) => [name, existsSync(path)]));
    /** A conversation's folder with an install, a file the bot made, and a kept tool result. */
    const fill = (botId: string, threadId: string) => {
      const site = join(folder(botId, threadId), "site");
      put(join(site, "node_modules", ".package-lock.json"));
      return {
        install: put(join(site, "node_modules", "react", "index.js")),
        made: put(join(site, "package.json")),
        results: put(join(dataDir, "tool-results", threadId, `${"a".repeat(64)}.txt`)),
      };
    };
    const chat = async (botId: string, as?: { cookie: string }) => {
      const { task } = await api("POST", `/api/bots/${botId}/tasks`, { title: "Work" }, as);
      await api("POST", `/api/bots/${botId}/messages`, { text: "hello", threadId: task.threadId }, as);
      await vi.waitFor(async () => {
        const { messages } = await api("GET", `/api/threads/${task.threadId}/messages`, undefined, as);
        expect(messages.some((message: any) => message.role === "bot" && message.kind === "text" && message.text)).toBe(true);
      }, { timeout: 40_000, interval: 250 });
      return task.threadId as string;
    };
    const claudeSession = async (botId: string, threadId: string) => vi.waitFor(() => {
      const task = readRegistry(dataDir).bots.find((one) => one.id === botId)!.tasks!.find((one: any) => one.threadId === threadId) as any;
      const cursor = Object.values(task.resumeCursors ?? {})[0] as string;
      expect(cursor).toBeTruthy();
      const found = (readdirSync(dataDir, { recursive: true }) as string[]).find((path) => path.endsWith(`${cursor}.jsonl`) && path.includes("projects"));
      expect(found).toBeTruthy();
      return { session: join(dataDir, found!) };
    }, { timeout: 10_000 });

    const session = async (engine: string, botId: string, threadId: string) => (engine === "claude" ? claudeSession(botId, threadId) : {});
    const kept = await Promise.all(ENGINES.map(async (engine) => {
      const { bot } = await api("POST", "/api/bots", { name: `Tidy ${engine}`, visibility: "everyone" });
      if (engine !== "claude") await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: engine, model: engine === "pi" ? "openai/gpt-4o" : "fake-model" } });
      const stays = await chat(bot.id);
      return { engine, botId: bot.id as string, other: { ...fill(bot.id, stays), ...await session(engine, bot.id, stays) } };
    }));
    const claude = kept[0]!;
    const hers = await chat(claude.botId, ana);
    const herFiles = { ...fill(claude.botId, hers), ...await claudeSession(claude.botId, hers) };
    const { group } = await api("POST", "/api/groups", { name: "Hall", memberIds: [claude.botId] });
    const roomFiles = fill(claude.botId, group.threadId);
    const botFiles = { memory: put(join(dataDir, "workspaces", claude.botId, "memory", "notes.md")), data: put(join(dataDir, "workspaces", claude.botId, "report.md")) };
    // Last, so the server's cap on idle engines closes the others' first.
    const worlds = await Promise.all(kept.map(async (world) => {
      const gone = await chat(world.botId);
      return { ...world, gone, mine: { ...fill(world.botId, gone), ...await session(world.engine, world.botId, gone) } };
    }));
    for (const world of worlds) expect(workingIn(folder(world.botId, world.gone)), world.engine).not.toEqual([]);

    // The fake's own dump sits among the saved definitions and names the last folder it ran in.
    put(fixture.fixtureDumpPath);
    await Promise.all(worlds.map((world) => api("DELETE", `/api/bots/${world.botId}/tasks/${world.gone}`)));

    for (const world of worlds) {
      await vi.waitFor(() => expect(there(world.mine), world.engine).toEqual({ install: false, made: true, results: false, ...(world.engine === "claude" ? { session: false } : {}) }), { timeout: 45_000, interval: 250 });
      expect(workingIn(folder(world.botId, world.gone)), world.engine).toEqual([]);
      for (const kind of ["events", "native"]) expect(existsSync(join(dataDir, kind, `${world.gone}.ndjson`)), `${world.engine} ${kind}`).toBe(false);
      expect(Object.values(there(world.other)), world.engine).not.toContain(false);
    }
    for (const files of [herFiles, roomFiles, botFiles]) expect(Object.values(there(files))).not.toContain(false);
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}\n${readFileSync(fixture.info.logPath, "utf8").slice(-3_000)}`, { cause: error });
  } finally {
    await fixture.close();
  }
}, 180_000);
