// Waiting for the responsible (ADR 0021), on a real server with the scripted fake engine, restarted in the middle.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchRestartableServer } from "./testing/restartable-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const note = (text: string) => ({ tool: "memory_log", arguments: { text } });
const ASK_KEY = { tool: "request_credential", arguments: { credential_id: "ttsKey", reason: "Fixture continuation" } };

it("waits for the responsible, across a restart, and runs only what they allow, once, in that run", async () => {
  const server = await launchRestartableServer({ scripted: true });
  try {
    const api = (path: string, body?: unknown, method?: string): Promise<any> => server.api(method ?? (body === undefined ? "GET" : "POST"), path, body).then((answer: any) => answer.body);
    const bot = (await api("/api/bots", withOnly({ name: "Clive" }, "automations", "credentials"))).bot;
    const plan = (turns: unknown[]) => {
      writeFileSync(join(server.dataDir, "room-plan.json.evidence.jsonl"), "");
      writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { turns } }));
    };
    const routine = (await api("/api/routines", { name: "Queue", botId: bot.id, prompt: "Summarize the queue.", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true })).routine;
    await api(`/api/automations/${routine.id}/mandate`, { classes: [], native: "refused", outside: "wait" }, "PUT");
    const notes = () => JSON.stringify(readdirSync(server.dataDir, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".md") && path.includes(bot.id)).map((path) => readFileSync(join(server.dataDir, path), "utf8")));
    const run = async () => ((await api("/api/routines")).runs as Array<any>).filter((one) => one.routineId === routine.id).sort((a, b) => b.createdAt - a.createdAt)[0];
    const status = async (wanted: string) => expect.poll(async () => (await run())?.status, { timeout: 60_000 }).toBe(wanted);
    const activity = () => api(`/api/automations/${routine.id}/activity`);
    const cards = async () => ((await api(`/api/threads/${(await run()).threadId}/messages`)).messages as Array<any>).filter((one) => one.card?.requestId);
    const launch = async () => { await api(`/api/routines/${routine.id}/run`, {}); await status("waiting"); return (await activity()).pendings[0]; };
    const answer = (id: string, allow: boolean) => api(`/api/automations/${routine.id}/pendings/${id}`, { allow });

    // Allowed after a restart: the same run goes on and the call runs once.
    plan([{ steps: [{ ...note("First note."), expectError: true }] }, { steps: [note("First note.")] }]);
    const first = await launch();
    expect(first).toMatchObject({ tool: "memory_log", mine: true });
    expect(await cards()).toEqual([]);
    const firstRun = (await run()).id;
    await server.stop();
    await server.start();
    await status("waiting");
    expect((await activity()).pendings.map((one: any) => one.id)).toEqual([first.id]);
    await answer(first.id, true);
    await status("completed");
    expect((await run()).id).toBe(firstRun);
    expect(notes()).toContain("First note.");

    // The next run asks again, and a no runs nothing.
    plan([{ steps: [{ ...note("Second note."), expectError: true }] }, { steps: [{ ...note("Second note."), expectError: true }] }]);
    const second = await launch();
    expect(second.id).not.toBe(first.id);
    await answer(second.id, false);
    await status("completed");
    expect(notes()).not.toContain("Second note.");
    expect((await activity()).pendings).toEqual([]);
  } finally { await server.close(); }
}, 240_000);

it("answers a wait from the responsible's own conversation: a yes only by their card, a no at once", async () => {
  const server = await launchRestartableServer({ scripted: true });
  try {
    const api = (path: string, body?: unknown, method?: string): Promise<any> => server.api(method ?? (body === undefined ? "GET" : "POST"), path, body).then((answer: any) => answer.body);
    const bot = (await api("/api/bots", withOnly({ name: "Clive" }, "automations", "credentials"))).bot;
    const plan = (turns: unknown[]) => {
      writeFileSync(join(server.dataDir, "room-plan.json.evidence.jsonl"), "");
      writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { turns } }));
    };
    const routine = (await api("/api/routines", { name: "Queue", botId: bot.id, prompt: "Summarize the queue.", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true })).routine;
    await api(`/api/automations/${routine.id}/mandate`, { classes: [], native: "refused", outside: "wait" }, "PUT");
    const notes = () => JSON.stringify(readdirSync(server.dataDir, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".md") && path.includes(bot.id)).map((path) => readFileSync(join(server.dataDir, path), "utf8")));
    const run = async () => ((await api("/api/routines")).runs as Array<any>).filter((one) => one.routineId === routine.id).sort((a, b) => b.createdAt - a.createdAt)[0];
    const status = async (wanted: string) => expect.poll(async () => (await run())?.status, { timeout: 60_000 }).toBe(wanted);
    const activity = () => api(`/api/automations/${routine.id}/activity`);
    const launch = async () => { await api(`/api/routines/${routine.id}/run`, {}); await status("waiting"); return (await activity()).pendings[0]; };
    const lines = async () => (await api(`/api/threads/${bot.threadId}/messages?limit=100`)).messages as Array<any>;
    const say = async (text: string) => { await api(`/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId }); };
    const answering = (action: "allow" | "deny", id: string) => ({ tool: "trigger", arguments: { action, trigger_id: id } });

    plan([{ steps: [{ ...note("First note."), expectError: true }] }]);
    const first = await launch();
    plan([{ steps: [answering("allow", first.id)] }, { steps: [note("First note.")] }]);
    await say("Allow what the Queue routine is waiting for.");
    const card = async () => (await lines()).find((one) => one.card?.pendingRequest)?.card;
    await expect.poll(card, { timeout: 60_000 }).toBeTruthy();
    // The model's say-so changes nothing: the action waits until the person presses the card.
    expect((await activity()).pendings.map((one: any) => one.id)).toEqual([first.id]);
    await api(`/api/threads/${bot.threadId}/respond`, { requestId: (await card()).requestId, behavior: "allow" });
    await status("completed");
    expect(notes()).toContain("First note.");

    plan([{ steps: [{ ...note("Second note."), expectError: true }] }]);
    const second = await launch();
    plan([{ steps: [answering("deny", second.id)] }, { steps: [{ ...note("Second note."), expectError: true }] }]);
    await say("Refuse what the Queue routine is waiting for.");
    await status("completed");
    expect(notes()).not.toContain("Second note.");
    expect((await activity()).pendings).toEqual([]);
  } finally { await server.close(); }
}, 240_000);

it("keeps the turn that continues a routine's run the automation's, not a person's", async () => {
  const server = await launchRestartableServer({ scripted: true });
  try {
    const api = (path: string, body?: unknown): Promise<any> => server.api(body === undefined ? "GET" : "POST", path, body).then((answer: any) => answer.body);
    const bot = (await api("/api/bots", withOnly({ name: "Clive" }, "automations", "credentials"))).bot;
    writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { turns: [{ steps: [ASK_KEY] }, { steps: [{ ...note("The queue is empty."), expectError: true }] }] } }));
    const routine = (await api("/api/routines", { name: "Queue", botId: bot.id, prompt: "Summarize the queue.", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true })).routine;
    const run = async () => ((await api("/api/routines")).runs as Array<any>).filter((one) => one.routineId === routine.id).sort((a, b) => b.createdAt - a.createdAt)[0];
    await api(`/api/routines/${routine.id}/run`, {});
    await expect.poll(async () => (await run())?.status, { timeout: 60_000 }).toBe("waiting");
    const threadId = (await run()).threadId;
    const card = ((await api(`/api/threads/${threadId}/messages`)).messages as Array<any>).find((one) => one.kind === "secret");
    await api(`/api/bots/${bot.id}/secret-cards/${card.id}/dismiss`, { threadId });
    await expect.poll(async () => (await run())?.status, { timeout: 60_000 }).toBe("completed");

    const events = (await api(`/api/automations/${routine.id}/activity`)).events as Array<{ type: string; tool?: string }>;
    expect(events.filter((one) => one.type === "mandate-refused").map((one) => one.tool)).toEqual(["memory_log"]);
    const evidence = `${server.planPath}.evidence.jsonl`;
    expect(existsSync(evidence) && readFileSync(evidence, "utf8").trim().split("\n").length).toBe(2);
  } finally { await server.close(); }
}, 240_000);
