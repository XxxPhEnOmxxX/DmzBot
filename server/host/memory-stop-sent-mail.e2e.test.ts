// A run stopped to free memory after its mail went out (2026-12-29-18), on the real server with the scripted engine: the
// mail goes through the server's own mail tool to a mail server stood in inside the server process.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Message = { role: string; kind?: string; text?: string; tool?: { name?: string; ok?: boolean } };
const STOPPED = "Ran out of room, so I stopped this task to keep everything else running.";
const dir = mkdtempSync(join(tmpdir(), "dmz-memory-mail-"));
const mailLog = join(dir, "mail.jsonl"), plan = join(dir, "plan.json");
let server: IdentityServer, ana: string;

const lines = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
const sent = () => lines(mailLog).filter((one) => one.sent);
const turns = () => lines(`${plan}.evidence.jsonl`).length;
const messages = async (threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages?limit=50`, ana)).body.messages as Message[];
const dmzBot = async () => ((await server.answer("GET", "/api/bots", ana)).body.bots as { id: string; threadId: string; defaultBot?: unknown; busy?: boolean }[]).find((bot) => bot.defaultBot)!;

beforeAll(async () => {
  const step = { server: "email", tool: "EMAIL_SEND_MESSAGE", arguments: { to: ["carla@shop.example"], subject: "Order", text: "It ships today." } };
  writeFileSync(plan, "{}");
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("../testing/fake-mail-hooks.mjs", import.meta.url).href}`, DMZ_TEST_MAIL_LOG: mailLog,
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_memory-mail_0123456789abcdefAB", DMZ_TEST_PERSONAL_BOX: "1", DMZ_TEST_RETRY_CLOCK: "1",
    FAKE_CLAUDE_ROOM_PLAN: plan,
  });
  ana = server.cookieFor(["bots.manage", "bots.trust", "connections.own"]);
  const linked = await server.answer("POST", "/api/email/accounts", ana, {}, { address: "ana@shop.example", password: "ana-mail-secret-5531", imapHost: "8.8.8.8", smtpHost: "8.8.4.4", smtpPort: 465 });
  expect(linked.body, server.output().slice(-1500)).toMatchObject({ ok: true });
  const bot = await dmzBot();
  expect((await server.answer("PATCH", `/api/bots/${bot.id}`, ana, {}, { approvalMode: "full" })).status).toBe(200);
  writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [step], failExactly: STOPPED } }));
}, 180_000);
afterAll(async () => { await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

it("does not send the mail again: the run is not started again by itself, and the person sees that it stopped", async () => {
  const bot = await dmzBot();
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { threadId: bot.threadId, text: "Tell Carla that her order ships today." })).status).toBeLessThan(300);
  await expect.poll(sent, { timeout: 40_000 }).toHaveLength(1);
  await expect.poll(async () => (await messages(bot.threadId)).filter((one) => one.tool?.ok === false).length, { timeout: 30_000 }).toBeGreaterThan(0);
  // Well past the second after which a run stopped for memory starts again under the retry clock.
  await new Promise((resolve) => setTimeout(resolve, 6_000));
  expect(sent()).toHaveLength(1);
  expect(turns()).toBe(1);
  expect((await messages(bot.threadId)).filter((one) => one.tool?.ok === false).map((one) => one.tool!.name)).toEqual([`error: ${STOPPED}`]);
}, 120_000);

it("still starts by itself a run stopped before it did anything outside", async () => {
  const bot = await dmzBot(), before = turns();
  writeFileSync(plan, JSON.stringify({ [bot.id]: { failExactly: STOPPED } }));
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { threadId: bot.threadId, text: "Which orders ship today?" })).status).toBeLessThan(300);
  await expect.poll(() => turns() - before, { timeout: 40_000 }).toBe(2);
  expect(sent()).toHaveLength(1);
}, 120_000);
