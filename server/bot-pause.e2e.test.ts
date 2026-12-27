// Pausing on a real server, its AI a fixture whose turns never end (FAKE_CLAUDE_MODE=hang), so there is always work to stop.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, type VerificationServer } from "../scripts/control-dmz.ts";

let fixture: VerificationServer;
const call = async (method: string, path: string, body?: unknown) => {
  const answer = await fixture.api!(method, path, body);
  return { status: answer.status, body: answer.body as Record<string, any> };
};
const ok = async (method: string, path: string, body?: unknown) => {
  const answer = await call(method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const newBot = async (name: string) => (await runControlDmz(["new-bot", "--name", name], { env: fixture.auth!.env }) as { bot: { id: string; activeTaskId: string } }).bot;
const send = (bot: { id: string; activeTaskId: string }, text: string) => call("POST", `/api/bots/${bot.id}/messages`, { text, threadId: bot.activeTaskId, sendId: randomUUID() });
const busy = async (botId: string) => ((await ok("GET", "/api/bots")).bots as Array<{ id: string; tasks?: Array<{ busy?: boolean }> }>)
  .find((bot) => bot.id === botId)?.tasks?.some((task) => task.busy) === true;

beforeAll(async () => { fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "hang" }, undefined, undefined, undefined, undefined, []); }, 120_000);
afterAll(async () => { await fixture?.close(); });

it("pausing a bot stops its running work and refuses new work until it is resumed", async () => {
  const ada = await newBot("Ada");
  expect((await send(ada, "Start a long job.")).status).toBeLessThan(300);
  await expect.poll(() => busy(ada.id), { timeout: 20_000 }).toBe(true);

  expect(await ok("POST", "/api/paused", { kind: "bot", id: ada.id, paused: true })).toMatchObject({ bots: [ada.id], heldBots: [ada.id], stopped: 1 });
  await expect.poll(() => busy(ada.id), { timeout: 20_000 }).toBe(false);
  expect((await ok("GET", "/api/config")).heldBots).toEqual([ada.id]);

  const refused = await send(ada, "One more thing.");
  expect(refused.status).toBe(409);
  expect(refused.body).toMatchObject({ code: "bot_held" });
  expect(JSON.stringify(refused.body)).toContain("Ada is paused");

  expect(await ok("POST", "/api/paused", { kind: "bot", id: ada.id, paused: false })).toMatchObject({ bots: [], heldBots: [], stopped: 0 });
  expect((await send(ada, "Carry on.")).status).toBeLessThan(300);
  await expect.poll(() => busy(ada.id), { timeout: 20_000 }).toBe(true);
}, 120_000);

// Proof of 2026-12-27-32, item 6: a message already waiting in line when its bot is paused is not run on resume, but
// neither is it dropped in silence.
it("keeps a waiting message in the conversation, saying why it did not start", async () => {
  const cid = await newBot("Cid");
  expect((await send(cid, "Start a long job.")).status).toBeLessThan(300);
  await expect.poll(() => busy(cid.id), { timeout: 20_000 }).toBe(true);
  expect(await ok("POST", `/api/bots/${cid.id}/messages`, { text: "Then send the report.", threadId: cid.activeTaskId, sendId: randomUUID(), followUp: "queue" })).toMatchObject({ queued: true });

  await ok("POST", "/api/paused", { kind: "bot", id: cid.id, paused: true });
  const lines = async () => ((await ok("GET", `/api/threads/${cid.activeTaskId}/messages?limit=30`)).messages as Array<{ text?: string; tool?: { name?: string } }>)
    .map((row) => row.tool?.name ?? row.text ?? "");
  await expect.poll(async () => (await lines()).join("\n"), { timeout: 20_000 }).toContain("queued message could not start");
  const kept = await lines();
  const at = kept.indexOf("Then send the report.");
  expect(at).toBeGreaterThanOrEqual(0);
  expect(kept[at + 1]).toContain("Cid is paused");
}, 120_000);

it("a paused bot's webhook turns the event away, for its sender to send again", async () => {
  const bea = await newBot("Bea");
  const { credential } = await ok("POST", "/api/webhooks", { name: "Orders", prompt: "Handle it", botId: bea.id });
  const deliver = async () => {
    const answer = await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "order-1" }, body: "{}" });
    return { status: answer.status, body: await answer.json() as Record<string, unknown> };
  };
  await ok("POST", "/api/paused", { kind: "bot", id: bea.id, paused: true });
  expect(await deliver()).toMatchObject({ status: 409, body: { code: "bot_held" } });
  await ok("POST", "/api/paused", { kind: "bot", id: bea.id, paused: false });
  expect(await deliver()).toMatchObject({ status: 202, body: { accepted: true, duplicate: false } });
  await ok("POST", "/api/paused", { kind: "bot", id: bea.id, paused: true });
}, 120_000);

it("a department is no longer something to pause", async () => {
  expect((await call("POST", "/api/paused", { kind: "department", id: "Sales", paused: true })).status).toBe(400);
  expect(await ok("GET", "/api/paused")).not.toHaveProperty("departments");
}, 120_000);

it("a paused bot's API answers 409 bot_held, and keeps no thread of the refused call", async () => {
  const dee = await newBot("Dee");
  const { key, url } = await ok("POST", `/api/bots/${dee.id}/bot-api`, { enabled: true });
  const threads = async () => ((await ok("GET", "/api/bots")).bots as Array<{ id: string; tasks?: unknown[] }>).find((bot) => bot.id === dee.id)?.tasks?.length;
  const before = await threads();
  await ok("POST", "/api/paused", { kind: "bot", id: dee.id, paused: true });
  const answer = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ message: "Hello" }) });
  expect({ status: answer.status, body: await answer.json() }).toEqual({ status: 409, body: { error: "The bot is paused, so it did not take this call. Send it again after it is resumed.", code: "bot_held" } });
  expect(await threads()).toBe(before);
}, 120_000);
