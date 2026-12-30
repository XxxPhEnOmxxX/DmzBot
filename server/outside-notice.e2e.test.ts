// End to end on a disposable server: a conversation a webhook opened tells its bot only that a turned-off capability can't be
// done there, and goes on saying the same, on the same engine process, when a person writes in it between two deliveries.
import { withEverything } from "./testing/bot-with-everything.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

let session: Awaited<ReturnType<typeof launchVerificationServer>>;
beforeAll(async () => { session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true }); }, 120_000);
afterAll(async () => { await session?.close(); });

async function api(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<any> {
  const response = await fixtureFetch(session.info.url + path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { "content-type": "application/json" } }, session.auth!);
  const answer = await response.json() as any;
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(answer)}`);
  return answer;
}
const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;

it("keeps one notice for a conversation a webhook opened, whoever writes in it", async () => {
  const planPath = join(session.info.dataDir, "room-plan.json"), evidencePath = `${planPath}.evidence.jsonl`;
  // Everything connected, because the line below names only what was turned off: "Turned off for you: Pages and apps." comes out exactly so.
  const bot = (await api("/api/bots", withEverything({ name: "Front desk" }), "POST")).bot;
  await api(`/api/bots/${bot.id}`, { computer: "off", approvalMode: "auto", toolsOff: ["pages"] }, "PATCH");
  writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps: [], reply: "Done." } }));
  const rows = () => (existsSync(evidencePath) ? readFileSync(evidencePath, "utf8").trim().split("\n").filter(Boolean) : []).map((line) => JSON.parse(line));
  /** The turn's own row, and the system prompt its engine process was started with. */
  const played = () => { const row = rows().at(-1); return { threadId: row.threadId as string, pid: row.pid as number, stable: JSON.parse(readFileSync(session.fixtureDumpPath, "utf8")).systemPromptFile as string }; };
  const hook = await api("/api/webhooks", { name: "Customers", prompt: "Answer the customer.", botId: bot.id, sameConversation: true });
  // Without the mandate the event's turn runs at Ask (ADR 0021) and the engine restarts between it and the person's.
  await api(`/api/automations/${hook.webhook.id}/mandate`, { classes: [], native: "free", outside: "refuse" }, "PUT");
  let deliveries = 0;
  const deliver = async () => {
    const before = rows().length;
    const response = await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": `event-${deliveries += 1}` }, body: JSON.stringify({ text: "Hi" }), signal: AbortSignal.timeout(5_000) });
    expect(response.status).toBe(202);
    await expect.poll(() => rows().length, { timeout: 30_000 }).toBe(before + 1);
    const row = played();
    expect((await cli("wait", "--bot", bot.id, "--task", row.threadId, "--timeout", "30")).status).toBe("settled");
    return row;
  };
  const write = async (threadId: string) => {
    await cli("send", "--bot", bot.id, "--task", threadId, "--text", "Any news?");
    expect((await cli("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    return played();
  };

  const first = await deliver();
  expect(first.stable).toContain("Not available here: Pages and apps.");
  expect(first.stable).not.toContain("Turned off for you");
  const person = await write(first.threadId), second = await deliver(), again = await write(first.threadId);
  for (const row of [person, second, again]) expect(row).toEqual(first);

  expect((await write(bot.threadId)).stable, "a person's own chat").toContain("Turned off for you: Pages and apps.");

  // A bot with the minimum, woken from outside, is told to keep the request, and nothing of it shows in the conversation.
  const plain = (await api("/api/bots", { name: "Back desk" }, "POST")).bot;
  await api(`/api/bots/${plain.id}`, { approvalMode: "auto" }, "PATCH");
  writeFileSync(planPath, JSON.stringify({ [plain.id]: { steps: [{ tool: "request_connection", arguments: { item: "automations", reason: "A reminder was asked." } }], reply: "I can't do that here." } }));
  const other = await api("/api/webhooks", { name: "Reminders", prompt: "Answer the customer.", botId: plain.id, sameConversation: true });
  await api(`/api/automations/${other.webhook.id}/mandate`, { classes: [], native: "free", outside: "refuse" }, "PUT");
  const before = rows().length;
  const response = await fetch(other.credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "reminder-1" }, body: JSON.stringify({ text: "Warn me tomorrow." }), signal: AbortSignal.timeout(5_000) });
  expect(response.status).toBe(202);
  await expect.poll(() => rows().length, { timeout: 30_000 }).toBe(before + 1);
  const asked = played();
  expect((await cli("wait", "--bot", plain.id, "--task", asked.threadId, "--timeout", "30")).status).toBe("settled");
  expect(asked.stable).toContain("Routines and waits (automations)");
  expect(asked.stable).toContain("first call request_connection once with its id");
  // The turn's own call was kept, as somebody outside's.
  expect(readFileSync(join(session.info.dataDir, "connection-requests.json"), "utf8")).toMatch(/"automations"[^}]*"asked":\s*"outside"/);
}, 180_000);
