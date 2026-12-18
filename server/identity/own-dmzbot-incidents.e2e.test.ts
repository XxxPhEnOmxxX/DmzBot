// A failed turn of a person's bot, with no Chief of Staff, is retried once and told to their own DmzBot (2026-12-17-43);
// what failed in another person's chat with that bot never gets there.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; defaultBot?: { person?: string }; tasks?: { threadId: string; title: string }[] };
type Row = { role: string; kind: string; text?: string };

let server: IdentityServer;
let owner: string, bia: string, bot: Bot;
const bots = async (who: string) => (await server.answer("GET", "/api/bots", who)).body.bots as Bot[];
const rows = async (who: string, threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages`, who)).body.messages as Row[];
const dmzBot = async (who: string) => (await bots(who)).find((one) => one.defaultBot?.person)!;
/** Everything in every chat of the person's DmzBot. */
async function told(who: string) {
  const own = await dmzBot(who), seen: Row[] = [];
  for (const task of own.tasks ?? []) seen.push(...await rows(who, task.threadId));
  return JSON.stringify(seen);
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "api-error", FAKE_CLAUDE_API_ERROR: "the ledger tool crashed" });
  owner = server.ownerCookie();
  bia = server.cookieFor([]);
  await dmzBot(owner);
  await dmzBot(bia);
  bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Shared" })).body.bot as Bot;
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 150_000);
afterAll(async () => { await server?.stop(); });

const send = async (who: string, threadId: string, text: string) =>
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, who, {}, { text, threadId })).status).toBeLessThan(300);
const retried = (lines: Row[]) => lines.filter((row) => row.text?.startsWith("[From DmzBot · retry"));

describe("a failed turn of a person's bot with no Chief of Staff", () => {
  it("is not told to the owner's DmzBot when it failed in another person's chat", async () => {
    const threadId = ((await server.answer("POST", `/api/bots/${bot.id}/tasks`, bia)).body.task as { threadId: string }).threadId;
    await send(bia, threadId, "BIA-ONLY ledger question");
    await vi.waitFor(async () => expect((await server.answer("GET", "/api/notifications", bia)).body.notifications).not.toEqual([]), { timeout: 40_000 });
    await new Promise((done) => setTimeout(done, 2_000));
    expect(await told(owner)).not.toContain("BIA-ONLY");
    expect(retried(await rows(bia, threadId))).toEqual([]);
  }, 120_000);

  it("is retried once in the owner's own chat, and their DmzBot hears how it ended", async () => {
    await send(owner, bot.threadId, "OWNER-ASK ledger question");
    await vi.waitFor(async () => expect(await told(owner)).toContain("already retried this run once"), { timeout: 60_000, interval: 500 });
    expect(retried(await rows(owner, bot.threadId))).toHaveLength(1);
    const heard = await told(owner);
    expect(heard).toContain("OWNER-ASK");
    expect(heard).not.toContain("BIA-ONLY");
    expect(await told(bia)).not.toContain("OWNER-ASK");
  }, 120_000);
});
