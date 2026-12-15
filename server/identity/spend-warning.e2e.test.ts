// A spend warning on a server goes to who holds usage.manage with the bot and the amount, and never with a conversation,
// even to a person who cannot see that bot (decision D8, 2026-12-13-04).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Frame = { event: string; data: Record<string, unknown> };
const isSpendWarning = (e: Frame) => e.data.kind === "notify" && (e.data.notification as { kind?: string }).kind === "spend";

describe("the spend warning on a server", () => {
  let server: IdentityServer;
  beforeAll(async () => { server = await startIdentityServer(); }, 60_000);
  afterAll(async () => { await server?.stop(); });

  it("reaches who holds usage.manage without seeing the bot, names no conversation, and skips who does not hold it", async () => {
    const owner = server.ownerCookie();
    const usage = server.cookieFor(["usage.manage"]);
    const audit = server.cookieFor(["audit.view"]);
    const usageStream = server.stream(usage);
    const auditStream = server.stream(audit);
    const cursor = String((await usageStream.waitFor((e) => e.event === "hello")).data.cursor);
    await auditStream.waitFor((e) => e.event === "hello");
    expect((await server.answer("PATCH", "/api/config", owner, {}, { budgets: { monthlyUsd: 0.01 } })).status).toBe(200);
    const bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Teller", visibility: "admins" })).body.bot as { id: string; threadId: string };
    expect(((await server.answer("GET", "/api/bots", usage)).body.bots as { id: string }[]).some((one) => one.id === bot.id)).toBe(false);
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { text: "hello", threadId: bot.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    const live = (await usageStream.waitFor(isSpendWarning, 60_000)).data.notification as Record<string, unknown>;
    expect(live).toMatchObject({ kind: "spend", botId: bot.id, botName: "Teller" });
    expect(live.body).toMatch(/\$/);
    expect(JSON.stringify(live)).not.toContain(bot.threadId);
    expect(live.threadId ?? "").toBe("");

    const listed = ((await server.answer("GET", "/api/notifications", usage)).body.notifications as Record<string, unknown>[]).filter((one) => one.kind === "spend");
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ botId: bot.id, botName: "Teller" });
    expect(JSON.stringify(listed)).not.toContain(bot.threadId);
    expect(((await server.answer("GET", "/api/notifications", audit)).body.notifications as { kind: string }[]).some((one) => one.kind === "spend")).toBe(false);

    expect((await server.answer("POST", `/api/notifications/${listed[0]!.id as string}/read`, usage)).status).toBe(200);
    const after = (await server.answer("GET", "/api/notifications", usage)).body.notifications as { kind: string; read: boolean }[];
    expect(after.find((one) => one.kind === "spend")?.read).toBe(true);

    const replay = server.stream(usage, `?since=${encodeURIComponent(cursor)}`);
    await replay.waitFor((e) => e.event === "hello");
    await replay.waitFor(isSpendWarning, 30_000);
    expect(JSON.stringify(replay.events.filter(isSpendWarning))).not.toContain(bot.threadId);

    // A frame everyone gets, sent after the warning: once it arrives, the warning would have arrived too.
    expect((await server.answer("PATCH", "/api/config", owner, {}, { language: "pt-br" })).status).toBe(200);
    await auditStream.waitFor((e) => e.event === "config");
    expect(auditStream.events.some(isSpendWarning)).toBe(false);
  }, 120_000);
});
