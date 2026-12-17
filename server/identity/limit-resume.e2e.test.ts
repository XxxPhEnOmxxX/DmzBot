// After a provider's usage limit in server mode (2026-12-17-10): who asked for the work continues it or tries again
// without providers.manage, and learns only what is held, never the account's usage or name.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let admin: string, ana: string, bia: string;
let bot: { id: string };
const files = mkdtempSync(join(tmpdir(), "dmz-limit-"));
const limited = join(files, "limited.json");

beforeAll(async () => {
  writeFileSync(limited, JSON.stringify({ status: "rejected", resetsAt: Math.floor(Date.now() / 1000) + 3_600, rateLimitType: "five_hour" }));
  server = await startIdentityServer({ FAKE_CLAUDE_LIMITED_FILE: limited });
  admin = server.ownerCookie();
  ana = server.cookieFor(["bots.create"]);
  bia = server.cookieFor(["bots.create"]);
  const made = await server.answer("POST", "/api/bots", admin, {}, { name: "Vera", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  bot = made.body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 90_000);

afterAll(async () => {
  await server?.stop();
  rmSync(files, { recursive: true, force: true });
});

type Limits = { engines: Record<string, unknown>[] };
const limits = async (cookie: string) => (await server.answer("GET", "/api/limit-resets", cookie)).body as unknown as Limits;
const thread = async (cookie: string) => {
  const made = await server.answer("POST", `/api/bots/${bot.id}/tasks`, cookie, {}, {});
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return (made.body.task as { threadId: string }).threadId;
};

describe("after a usage limit", () => {
  it("lets who asked continue and try again, and nobody who cannot see the conversation", async () => {
    const hers = await thread(ana), his = await thread(bia);
    const sent = await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { threadId: hers, text: "go", sendId: randomUUID() });
    expect(sent.status, JSON.stringify(sent.body)).toBe(202);
    await vi.waitFor(async () => expect((await limits(admin)).engines.some((limit) => limit.blocked)).toBe(true), { timeout: 30_000 });

    const seen = await limits(bia);
    expect(seen.engines).toEqual([{ engine: "claude", name: "Claude", driver: "claude", window: null, usedPercent: 100, resetsAt: expect.any(Number), blocked: true, held: true }]);
    expect(JSON.stringify(seen)).not.toContain("Fixture");

    const post = (cookie: string, action: "continue" | "release", body: Record<string, unknown>) => server.answer("POST", `/api/limit-resets/${action}`, cookie, {}, body);
    const herWork = { botId: bot.id, threadId: hers };
    expect((await post(bia, "continue", herWork)).status).toBe(404);
    expect((await post(bia, "release", { engine: "claude", ...herWork })).status).toBe(404);
    expect((await post(admin, "continue", herWork)).status, "an administrator does not see her conversation").toBe(404);
    expect((await post(bia, "release", { engine: "claude" })).status).toBe(403);
    expect((await post(bia, "release", { engine: "codex", botId: bot.id, threadId: his })).status).toBe(403);
    expect((await post(ana, "release", { engine: "claude" })).status).toBe(403);
    expect((await limits(admin)).engines.some((limit) => limit.blocked)).toBe(true);

    const continued = await post(ana, "continue", herWork);
    expect(continued.status, JSON.stringify(continued.body)).toBe(201);
    const released = await post(ana, "release", { engine: "claude", ...herWork });
    expect(released.status, JSON.stringify(released.body)).toBe(200);
    expect((released.body as unknown as Limits).engines).toEqual([]);
  }, 60_000);

  it("keeps moving an automation past the reset for providers.manage", async () => {
    expect((await server.answer("POST", "/api/limit-resets/after-reset", ana, {}, { routineId: "x", engine: "claude" })).status).toBe(403);
  });
});
