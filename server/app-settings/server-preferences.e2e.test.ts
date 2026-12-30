// Quiet hours and the preferred channel asked for through a bot on a server (2026-12-27-81), with the single line on:
// kept in the asking person's own folder, refused in a room; and nothing of it there while the single line is off.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Launch = { url: string; token: string };

let server: IdentityServer;
let folder: string, release: string, dataDir: string;
let owner: string, ana: string;
let bot: { id: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-server-preferences-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  ana = server.cookieFor(["bots.create"]);
  bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "setup"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

async function started(path: string, body: Record<string, unknown>, text: string): Promise<Launch> {
  expect((await server.answer("POST", path, ana, {}, { ...body, sendId: randomUUID() })).status).toBeLessThan(300);
  let dump: { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await vi.waitFor(() => {
    dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
    expect(JSON.stringify(dump!.prompt)).toContain(text);
  }, { timeout: 30_000, interval: 50 });
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token } = dump!.mcpConfig.mcpServers.agents.env;
  return { url: url!, token: token! };
}

async function privately(text: string): Promise<Launch> {
  const { threadId } = (await server.answer("POST", `/api/bots/${bot.id}/tasks`, ana, {}, { title: "Alone" })).body.task as { threadId: string };
  return started(`/api/bots/${bot.id}/messages`, { text, threadId }, text);
}

async function inRoom(text: string): Promise<Launch> {
  const room = (await server.answer("POST", "/api/groups", owner, {}, { name: "Hall", memberIds: [bot.id] })).body.group as { id: string; threadId: string };
  return started(`/api/groups/${room.id}/messages`, { text: `@Nova ${text}`, threadId: room.threadId }, text);
}

async function tool(launch: Launch, body: Record<string, unknown>): Promise<{ status: number; text: string }> {
  const res = await fetch(`${launch.url}/api/internal/app-settings`, { method: "POST", headers: { authorization: `Bearer ${launch.token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, text: JSON.stringify(await res.json()) };
}

async function settle(launch: Launch): Promise<void> {
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await tool(launch, { action: "places" })).status).toBe(401), { timeout: 30_000, interval: 50 });
  rmSync(release);
}

const saved = (): unknown[] => {
  const people = join(dataDir, "people");
  return (existsSync(people) ? readdirSync(people) : []).map((person) => join(people, person, "preferences.json")).filter((file) => existsSync(file))
    .map((file) => JSON.parse(readFileSync(file, "utf8")));
};
const QUIET = { action: "set", id: "profile.quietHours", value: { from: "21:30", to: "08:00" } };

describe("a person's preferences asked for through a bot on a server", () => {
  it("are not there while the single line is off", async () => {
    const launch = await privately("quiet hours, said ana early");
    try {
      expect((await tool(launch, QUIET)).status).toBeGreaterThanOrEqual(400);
      expect((await tool(launch, { action: "find", query: "quiet hours" })).text).not.toMatch(/quietHours/);
    } finally { await settle(launch); }
  }, 90_000);

  it("are kept for the person who asked, once it is on, and refused in a room", async () => {
    await server.restart((dir) => {
      dataDir = dir;
      const file = join(dir, "config.json");
      const config = JSON.parse(readFileSync(file, "utf8")) as { features?: Record<string, unknown> };
      writeFileSync(file, JSON.stringify({ ...config, features: { ...config.features, singleLine: true } }));
    });
    const hall = await inRoom("quiet hours in the hall, said ana");
    try {
      expect((await tool(hall, QUIET)).status).toBe(403);
      expect(saved()).toEqual([]);
    } finally { await settle(hall); }
    const launch = await privately("quiet hours, said ana");
    try {
      const set = await tool(launch, QUIET);
      expect(set.status, set.text).toBe(200);
      expect(saved()).toEqual([{ quiet: { from: "21:30", to: "08:00" } }]);
      const pigeon = await tool(launch, { action: "set", id: "profile.preferredChannel", value: "pigeon" });
      expect(pigeon.status).toBe(409);
      expect(pigeon.text).toMatch(/Channels: web/);
    } finally { await settle(launch); }
  }, 150_000);

  it("lets the owner of a bot say how often it asks again, and nobody else", async () => {
    const hers = (await server.answer("POST", "/api/bots", ana, {}, withOnly({ name: "Hers" }, "setup"))).body.bot as { id: string };
    const followUps = { max: 2, days: [2, 5] };
    expect((await server.answer("PATCH", `/api/bots/${hers.id}`, ana, {}, { followUps })).status).toBe(200);
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, ana, {}, { followUps })).status).toBeGreaterThanOrEqual(400);
  }, 60_000);
});
