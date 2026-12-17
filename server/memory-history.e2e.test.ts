// Against the real server in server mode (2026-12-17-13): a person reads, undoes and tidies their own memory of a bot, and
// nobody else does; a room's history is read by who reads the room now, and undone and tidied by those of them who manage
// bots. The fake engine holds a turn open so this test can write the room's memory with the token the turn was handed.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createHarnessClient } from "./drivers/agents-client.ts";
import { ADMINISTRATIVE_PERMISSIONS } from "../shared/identity/permissions.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-memory-history-"));
const gate = join(folder, "finish");
let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }); }, 120_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(folder); } });

const send = async (cookie: string, method: string, path: string, body?: unknown) => {
  const result = await server.answer(method, path, cookie, {}, body);
  expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
  return result.body as Record<string, any>;
};
const answered = async (cookie: string, method: string, path: string) => {
  const result = await server.answer(method, path, cookie, {}, method === "POST" ? {} : undefined);
  return [result.status, result.body];
};

it("keeps a person's own history to them, and a room's to who reads it now", async () => {
  const owner = server.ownerCookie(), ana = server.cookieFor([]), bia = server.cookieFor([]);
  const manager = server.cookieFor(["bots.manage"]), admin = server.cookieFor(ADMINISTRATIVE_PERMISSIONS);
  writeFileSync(gate, "finish");
  const { bot } = await send(owner, "POST", "/api/bots", { name: "Finance", visibility: "everyone" });

  // Her own layer.
  const mine = `/api/bots/${bot.id}/memory/mine`;
  await send(ana, "PUT", `${mine}/file?path=MEMORY.md`, { text: "- The Lantern clause\n" });
  await send(ana, "PUT", `${mine}/file?path=MEMORY.md`, { text: "- The Lantern clause\n- The Orchard clause\n" });
  const own = (await send(ana, "GET", `${mine}/journal`)).entries as { id: string; diff: string; before?: string }[];
  expect(own[0]!.diff).toContain("Orchard");
  expect(own[0]).not.toHaveProperty("before");
  for (const cookie of [bia, owner, manager, admin]) {
    expect(JSON.stringify((await send(cookie, "GET", `${mine}/journal`)).entries)).not.toContain("Lantern");
    expect((await server.answer("POST", `${mine}/journal/${own[0]!.id}/revert`, cookie, {}, {})).status).toBe(404);
  }
  // Her layer is not reached by its folder's name either.
  const layerName = `${bot.id}--member-p_${"a".repeat(22)}`;
  expect((await server.answer("GET", `/api/bots/${layerName}/memory/journal`, owner)).status).toBe(404);
  await send(ana, "POST", `${mine}/journal/${own[0]!.id}/revert`);
  expect((await send(ana, "GET", `${mine}/file?path=MEMORY.md`)).text).toBe("- The Lantern clause\n");
  expect(await send(ana, "GET", `${mine}/upkeep`)).toMatchObject({ enabled: true });
  expect(await send(ana, "POST", `${mine}/tidy`)).toMatchObject({ report: { expired: 0 } });

  // The room's layer, written by a turn there of someone who manages bots: nobody else's turn writes it.
  const { group } = await send(owner, "POST", "/api/groups", { name: "Office", memberIds: [bot.id] });
  rmSync(gate, { force: true });
  rmSync(server.dumpPath, { force: true });
  await send(owner, "POST", `/api/groups/${group.id}/messages`, { text: "@Finance note the term.", sendId: randomUUID() });
  await expect.poll(() => existsSync(server.dumpPath), { timeout: 60_000 }).toBe(true);
  const { env } = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } }).mcpConfig.mcpServers.agents!;
  const client = createHarnessClient(env.DMZ_HARNESS_URL!, env.DMZ_COMMS_TOKEN!);
  const saved = await client.apiResponse("/api/internal/memory", { method: "POST", body: JSON.stringify({ action: "append", text: "The room agreed on the Harbor term" }) });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  writeFileSync(gate, "finish");
  const room = `/api/groups/${group.id}/memory/${bot.id}`;
  const rows = async (cookie: string) => (await send(cookie, "GET", `${room}/journal`)).entries as { id: string; diff: string }[];
  await expect.poll(async () => JSON.stringify(await rows(ana)), { timeout: 60_000 }).toContain("Harbor");
  const [row] = (await rows(bia)).filter((one) => one.diff.includes("Harbor"));
  // A member reads it, and does not undo or tidy it.
  for (const path of [`${room}/journal/${row!.id}/revert`, `${room}/tidy`]) expect((await server.answer("POST", path, ana, {}, {})).status).toBe(403);
  expect(await send(bia, "GET", `${room}/upkeep`)).toMatchObject({ enabled: true });
  expect(await send(manager, "POST", `${room}/tidy`)).toMatchObject({ report: { expired: 0 } });
  await send(manager, "POST", `${room}/journal/${row!.id}/revert`);
  expect(JSON.stringify(await rows(ana))).toContain("Harbor");
  expect(JSON.stringify((await send(ana, "GET", `${mine}/journal`)).entries)).not.toContain("Harbor");

  // Out of the room, managing bots or not: exactly the answer of a room that never was.
  await send(owner, "PATCH", `/api/bots/${bot.id}`, { visibility: "admins" });
  const nothing = `/api/groups/g-never-was/memory/${bot.id}`;
  for (const cookie of [ana, manager]) {
    for (const [method, path] of [["GET", "journal"], ["GET", "upkeep"], ["POST", `journal/${row!.id}/revert`], ["POST", "tidy"]] as const) {
      if (cookie === ana && method === "POST") continue;
      expect(await answered(cookie, method, `${room}/${path}`)).toEqual(await answered(cookie, method, `${nothing}/${path}`));
      expect((await answered(cookie, method, `${room}/${path}`))[0]).toBe(404);
    }
  }
  expect((await rows(owner)).length).toBeGreaterThan(0);
}, 300_000);
