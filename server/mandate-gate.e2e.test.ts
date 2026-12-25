// The doors of a turn nobody watches (ADR 0021), on a real server with the scripted fake engine: a routine run.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";

const READ = { server: "data", tool: "data_sql", arguments: { sql: "SELECT 1 AS one" } };
const NOTE = { tool: "memory_log", arguments: { text: "The queue is empty." } };
const PROFILE = { tool: "propose_profile", arguments: { description: "Files the sheets.", reason: "Asked." } };

it("refuses what a routine has no mandate for, without a card, and lets it through once given", async () => {
  const session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true });
  try {
    const api = async (method: string, path: string, body?: unknown): Promise<any> => (await session.api!(method, path, body)).body;
    const bot = (await runControlDmz(["new-bot", "--name", "Clive"], { env: session.auth!.env }) as any).bot;
    await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
    const routine = (await api("POST", "/api/routines", { name: "Queue", botId: bot.id, prompt: "Summarize the queue.", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true })).routine;
    const notes = () => JSON.stringify(readdirSync(session.info.dataDir, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".md") && path.includes(bot.id)).map((path) => readFileSync(join(session.info.dataDir, path), "utf8")));
    const events = async () => (await api("GET", `/api/automations/${routine.id}/activity`)).events as Array<{ type: string; tool?: string }>;
    const finished = async (runs: number) => ((await api("GET", "/api/routines")).runs as Array<{ routineId: string; status: string; threadId?: string }>).filter((run) => run.routineId === routine.id && run.status === "completed").length === runs;
    const run = async (steps: unknown[], runs: number) => {
      writeFileSync(join(session.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps, reply: "Done" } }));
      await api("POST", `/api/routines/${routine.id}/run`);
      await expect.poll(() => finished(runs), { timeout: 60_000 }).toBe(true);
    };
    const cards = async () => {
      const threads = ((await api("GET", "/api/routines")).runs as Array<{ threadId?: string }>).map((one) => one.threadId).filter(Boolean);
      const messages = await Promise.all(threads.map(async (id) => (await api("GET", `/api/threads/${id}/messages`)).messages as Array<any>));
      return messages.flat().filter((message) => message.card?.requestId);
    };

    // Reading and summarizing needs no mandate and records nothing.
    await run([READ], 1);
    expect(await events()).toEqual([]);

    await run([{ ...NOTE, expectError: true }, { ...PROFILE, expectError: true }], 2);
    expect(notes()).not.toContain("The queue is empty.");
    expect((await events()).filter((event) => event.type === "mandate-refused").map((event) => event.tool).sort()).toEqual(["memory_log", "propose_profile"]);
    expect(await cards()).toEqual([]);

    await api("PUT", `/api/automations/${routine.id}/mandate`, { classes: ["write"], native: "refused", outside: "refuse" });
    await run([NOTE, PROFILE], 3);
    expect(notes()).toContain("The queue is empty.");
    expect((await api("GET", "/api/bots")).bots.find((one: any) => one.id === bot.id).description).toBe("Files the sheets.");
  } finally { await session.close(); }
}, 240_000);
