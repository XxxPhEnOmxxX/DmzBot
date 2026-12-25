// Waiting for the responsible (ADR 0021), on a real server with the scripted fake engine.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";

const NOTE = { tool: "memory_log", arguments: { text: "The queue is empty." } };
const ASK_KEY = { tool: "request_credential", arguments: { credential_id: "ttsKey", reason: "Fixture continuation" } };

it("keeps the turn that continues a routine's run the automation's, not a person's", async () => {
  const session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true });
  try {
    const api = async (method: string, path: string, body?: unknown): Promise<any> => (await session.api!(method, path, body)).body;
    const bot = (await runControlDmz(["new-bot", "--name", "Clive"], { env: session.auth!.env }) as any).bot;
    const plan = join(session.info.dataDir, "room-plan.json");
    writeFileSync(plan, JSON.stringify({ [bot.id]: { turns: [{ steps: [ASK_KEY], reply: "Asked" }, { steps: [{ ...NOTE, expectError: true }], reply: "Done" }] } }));
    const routine = (await api("POST", "/api/routines", { name: "Queue", botId: bot.id, prompt: "Summarize the queue.", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true })).routine;
    const run = async () => ((await api("GET", "/api/routines")).runs as Array<any>).findLast((one) => one.routineId === routine.id);
    await api("POST", `/api/routines/${routine.id}/run`);
    await expect.poll(async () => (await run())?.status, { timeout: 60_000 }).toBe("waiting");
    const threadId = (await run()).threadId;
    const card = ((await api("GET", `/api/threads/${threadId}/messages`)).messages as Array<any>).find((one) => one.kind === "secret");
    await api("POST", `/api/bots/${bot.id}/secret-cards/${card.id}/dismiss`, { threadId });
    await expect.poll(async () => (await run())?.status, { timeout: 60_000 }).toBe("completed");

    const events = (await api("GET", `/api/automations/${routine.id}/activity`)).events as Array<{ type: string; tool?: string }>;
    expect(events.filter((one) => one.type === "mandate-refused").map((one) => one.tool)).toEqual(["memory_log"]);
    const evidence = `${plan}.evidence.jsonl`;
    expect(existsSync(evidence) && readFileSync(evidence, "utf8").trim().split("\n").length).toBe(2);
  } finally { await session.close(); }
}, 240_000);
