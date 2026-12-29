// The last guard against a message taken twice, by itself: whatever sends it, a messenger's delivery included, comes through
// the one place that accepts a send, and the same id is the same message there. Asked here by the web's own route, which has
// no guard before it. The messenger's own, which comes first, is in host/messenger-person.test.ts.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 60_000, interval: 100 };
let server: IdentityServer, folder: string, owner: string, bot: { id: string; threadId: string };
const at = (name: string) => join(folder, name);
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-send-twice-"));
  writeFileSync(at("replies.json"), JSON.stringify({ "plum price": "Plums are ten.", "hold-": "Held." }));
  writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
  server = await startIdentityServer({
    FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
  });
  owner = server.ownerCookie();
  bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Sales", visibility: "everyone" })).body.bot as typeof bot;
}, 240_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

const send = async (text: string, sendId: string) => await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { threadId: bot.threadId, text, sendId }) as { status: number; body: any };
const lines = async (role: string, words: string) => ((await server.answer("GET", `/api/threads/${bot.threadId}/messages?limit=100`, owner)).body.messages as { role: string; kind: string; text?: string }[]).filter((line) => line.role === role && line.kind === "text" && line.text?.includes(words));

it("a message sent twice by one id is one, answered once, also after the server came back", async () => {
  const id = randomUUID(), first = await send("plum price?", id);
  expect(first.status).toBeLessThan(300);
  await vi.waitFor(async () => { expect(await lines("bot", "Plums are ten."), server.output().slice(-2_000)).toHaveLength(1); }, WAIT);
  expect((await send("plum price?", id)).body.message?.id).toBe(first.body.message.id);
  await server.restart();
  expect((await send("plum price?", id)).body.message?.id).toBe(first.body.message.id);
  expect((await send("another price?", id)).status, "nor does the id take other words").toBe(409);
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  expect([(await lines("user", "plum price?")).length, (await lines("bot", "Plums are ten.")).length]).toEqual([1, 1]);
}, 180_000);

it("one that waits for a turn to end is one there too", async () => {
  await send("hold-on", randomUUID());
  await vi.waitFor(async () => { expect(await lines("user", "hold-on")).toHaveLength(1); }, WAIT);
  const id = randomUUID(), [first, second] = [await send("pear price?", id), await send("pear price?", id)];
  expect([first.status, second.status].every((status) => status < 300), JSON.stringify([first, second])).toBe(true);
  expect(second.body.queueId ?? second.body.message?.id).toBe(first.body.queueId ?? first.body.message?.id);
  writeFileSync(at("release"), "");
  // It may go into the turn that runs, which then answers both.
  await vi.waitFor(async () => { expect((await lines("user", "pear price?")).length, server.output().slice(-2_000)).toBeGreaterThan(0); }, WAIT);
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(await lines("user", "pear price?")).toHaveLength(1);
}, 120_000);
