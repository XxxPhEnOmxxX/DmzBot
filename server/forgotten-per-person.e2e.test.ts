// Against the real server in server mode (2026-12-17-19): what Ana has a bot forget still reaches Bia's About me when Bia
// says it, and Ana's memory history keeps none of its words. The fake engine holds a turn open so this test can call the
// agents tools with the token that turn was handed.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createHarnessClient } from "./drivers/agents-client.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-forgotten-"));
const gate = join(folder, "finish");
let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }); }, 120_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(folder); } });

it("forgets for the person who asked and nobody else, and no history brings it back to them", async () => {
  const owner = server.ownerCookie(), ana = server.cookieFor([]), bia = server.cookieFor([]);
  const send = async (cookie: string, method: string, path: string, body?: unknown) => {
    const result = await server.answer(method, path, cookie, {}, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
    return result.body as Record<string, any>;
  };
  writeFileSync(gate, "finish");
  const { bot } = await send(owner, "POST", "/api/bots", { name: "Finance", visibility: "everyone" });
  /** A turn of this person's, held open while `use` calls the memory tool with its token. */
  const inTurn = async (cookie: string, use: (memory: (body: Record<string, string>) => Promise<unknown>) => Promise<void>) => {
    const threadId = (await send(cookie, "POST", `/api/bots/${bot.id}/tasks`, { title: "Alone" })).task.threadId as string;
    rmSync(gate, { force: true });
    rmSync(server.dumpPath, { force: true });
    await send(cookie, "POST", `/api/bots/${bot.id}/messages`, { text: "Remember how I like things.", threadId, sendId: randomUUID() });
    await expect.poll(() => existsSync(server.dumpPath), { timeout: 60_000 }).toBe(true);
    const { env } = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } }).mcpConfig.mcpServers.agents!;
    const client = createHarnessClient(env.DMZ_HARNESS_URL!, env.DMZ_COMMS_TOKEN!);
    await use(async (body) => (await client.apiResponse("/api/internal/memory", { method: "POST", body: JSON.stringify(body) })).body);
    writeFileSync(gate, "finish");
    await expect.poll(async () => ((await send(cookie, "GET", "/api/bots")).bots as { id: string; tasks: { threadId: string; busy?: boolean }[] }[])
      .find((one) => one.id === bot.id)!.tasks.find((task) => task.threadId === threadId)!.busy, { timeout: 60_000 }).toBe(false);
  };

  const mine = `/api/bots/${bot.id}/memory/mine/file?path=MEMORY.md`;
  await send(ana, "PUT", mine, { text: "- Likes the Lantern clause\n" });
  await send(ana, "PUT", mine, { text: "- Likes the Lantern clause\n- Prefers mornings\n" });
  const data = dirname(server.dumpPath);
  const journals = () => readdirSync(join(data, "memory-journal")).filter((name) => name.startsWith(`${bot.id}--member-`));
  const history = () => journals().map((name) => readFileSync(join(data, "memory-journal", name), "utf8")).join("");
  await expect.poll(history, { timeout: 30_000 }).toContain("Lantern");

  await inTurn(ana, async (memory) => expect(await memory({ action: "forget", oldText: "Lantern clause" })).toMatchObject({ forgotten: ["Likes the Lantern clause"] }));
  await expect.poll(history, { timeout: 30_000 }).not.toContain("Lantern");
  expect(JSON.stringify(await send(ana, "GET", mine))).not.toContain("Lantern");

  await inTurn(bia, async (memory) => expect(await memory({ action: "prefer", text: "Likes the Lantern clause" })).toMatchObject({ preference: "saved" }));
  expect((await send(bia, "GET", "/api/me")).aboutMe).toContain("Lantern clause");
  expect((await send(ana, "GET", "/api/me")).aboutMe).not.toContain("Lantern");
  const lists = join(data, "people");
  const kept = readdirSync(lists).map((person) => join(lists, person, "learned.json")).filter(existsSync).map((file) => readFileSync(file, "utf8"));
  expect(kept.some((text) => text.includes("forgottenHashes"))).toBe(true);
  expect(kept.filter((text) => text.includes("forgottenHashes")).join("")).not.toContain("Lantern");
}, 300_000);
