// A turn that had already used a tool is not run again by a person's DmzBot, and costs it no turn: the person gets the
// notification alone. That it acted comes from the real turn (2026-12-17-43).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; defaultBot?: { person?: string }; tasks?: { threadId: string }[] };
type Row = { role: string; text?: string; tool?: { name?: string } };

const folder = mkdtempSync(join(tmpdir(), "dmz-own-dmzbot-acted-"));
let server: IdentityServer;
let owner: string, bot: Bot;
const bots = async () => (await server.answer("GET", "/api/bots", owner)).body.bots as Bot[];
const rows = async (threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages`, owner)).body.messages as Row[];

beforeAll(async () => {
  // Every launch finishes one tool call and then fails as a crash would.
  server = await startIdentityServer({ FAKE_CLAUDE_TRANSIENTS: "99", FAKE_CLAUDE_STATE: join(folder, "launches"), FAKE_CLAUDE_ANSWERED_FAILS: "1" });
  owner = server.ownerCookie();
  await bots();
  bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Ledger" })).body.bot as Bot;
}, 150_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

describe("a failed turn that had already used a tool, with no Chief of Staff", () => {
  it("is only a notification", async () => {
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { text: "OWNER-ASK read the notes", threadId: bot.threadId })).status).toBeLessThan(300);
    await vi.waitFor(async () => expect((await server.answer("GET", "/api/notifications", owner)).body.notifications).not.toEqual([]), { timeout: 40_000 });
    await new Promise((done) => setTimeout(done, 4_000));
    const seen = await rows(bot.threadId);
    expect(seen.some((row) => row.tool?.name?.startsWith("Read")), JSON.stringify(seen)).toBe(true);
    expect(seen.filter((row) => row.text?.startsWith("[From DmzBot · retry"))).toEqual([]);
    const own = (await bots()).find((one) => one.defaultBot?.person)!;
    const told: Row[] = [];
    for (const task of own.tasks ?? []) told.push(...await rows(task.threadId));
    expect(JSON.stringify(told)).not.toContain("OWNER-ASK");
  }, 120_000);
});
