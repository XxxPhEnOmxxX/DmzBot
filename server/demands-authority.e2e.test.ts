// A bot that the server wakes never opens a card (2026-12-27-81, P6), on a real server with the fake engine: at each of
// the four levels what would have opened one waits for the person, through a restart, and their yes lets that one action
// through once.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

import type { Demand } from "../shared/demands.ts";
import { openDemands } from "./demands/store.ts";
import type { PendingAction } from "./host/mandate-store.ts";
import { openRuntimeStore } from "./runtime/store.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const READ = { server: "data", tool: "data_sql", arguments: { sql: "SELECT 1 AS one" } };
const NOTE = (text: string) => ({ tool: "memory_log", arguments: { text } });
const BRIEF = (name: string) => ({ tool: "trigger", arguments: { action: "create", when: "schedule", name, instructions: "Summarize the queue.", schedule: { type: "weekly", time: "09:00", weekdays: ["monday"] } } });
const RUN = (command: string) => ({ tool_name: "Bash", input: { command } });
const refused = (step: object) => ({ ...step, expectError: true });

it("asks for no card in a turn it woke the bot for, and does what the person said yes to, once", async () => {
  const server = await launchRestartableServer({ scripted: true });
  const api = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<any> => {
    const response = await fixtureFetch(server.url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, server.auth!);
    const parsed = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(parsed)}`).toBeLessThan(300);
    return parsed;
  };
  const demands = (): Demand[] => {
    const db = new DatabaseSync(join(server.dataDir, "runtime.db"), { readOnly: true });
    try { return (db.prepare("SELECT json FROM demands ORDER BY created_at, rowid").all() as Array<{ json: string }>).map(({ json }) => JSON.parse(json) as Demand); } finally { db.close(); }
  };
  const pendingFile = join(server.dataDir, "mandate-pending.json");
  const pendings = (): PendingAction[] => { try { return JSON.parse(readFileSync(pendingFile, "utf8")).pending as PendingAction[]; } catch { return []; } };
  const evidence = () => readFileSync(`${server.planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { planKey?: string; approval?: { behavior: string; message?: string } });
  const approval = (key: string) => evidence().find((one) => one.planKey === key)?.approval;
  const routines = async () => ((await api("/api/routines")).routines as Array<{ name: string }>).map(({ name }) => name).sort();
  /** While the server is off. */
  const offline = (work: (store: ReturnType<typeof openDemands>) => void) => {
    const runtime = openRuntimeStore(join(server.dataDir, "runtime.db"));
    try { work(openDemands(runtime)); } finally { runtime.close(); }
  };
  try {
    const levels = ["ask", "edits", "auto", "full"] as const;
    const bots = Object.fromEntries(await Promise.all(levels.map(async (level) => {
      const { bot } = await api("/api/bots", withOnly({ name: `Bot ${level}` }, "automations", "data"));
      await api(`/api/bots/${bot.id}`, { approvalMode: level }, "PATCH");
      return [level, bot];
    }))) as Record<typeof levels[number], any>;
    /** Not the note, with its Undo, of what was applied at once. */
    const cards = async () => (await Promise.all(levels.map(async (level) => (await api(`/api/threads/${bots[level].threadId}/messages?limit=100`)).messages as any[]))).flat().filter((message) => message.card && !message.card.autoApplied);
    const say = (bot: any, text: string) => api(`/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId, sendId: crypto.randomUUID() });
    const hi = { key: "hi", match: ["HELLO"], reply: "Hi." };
    writeFileSync(server.planPath, JSON.stringify({
      [bots.ask.id]: { script: [hi,
        { key: "ask-1", match: ["DUE-ask"], steps: [READ, refused(BRIEF("Brief one")), refused(NOTE("nothing"))], reply: "Waiting." },
        { key: "ask-2", match: ["DUE-ask", "said yes"], steps: [BRIEF("Brief one"), refused(BRIEF("Brief two"))], reply: "Done one." },
        { key: "there", match: ["PERSON-HERE"], approve: RUN("rm -rf ./there"), reply: "Removed." }] },
      [bots.edits.id]: { script: [hi,
        { key: "edits-1", match: ["DUE-edits"], approve: RUN("rm -rf ./old"), reply: "Waiting." },
        { key: "edits-2", match: ["DUE-edits", "said yes"], approve: RUN("rm -rf ./old"), reply: "Removed." }] },
      [bots.auto.id]: { script: [hi,
        { key: "auto-1", match: ["DUE-auto"], approve: RUN("rm -rf ./old"), reply: "Waiting." },
        { key: "auto-2", match: ["DUE-auto", "said no"], approve: RUN("rm -rf ./old"), reply: "Left it." }] },
      // At Full access the engine asks nothing, and a note goes in while nothing from outside was read.
      [bots.full.id]: { script: [hi,
        { key: "full-1", match: ["DUE-full"], steps: [NOTE("The queue is empty."), READ, refused(BRIEF("Brief full"))], reply: "Waiting." }] },
    }));
    await server.stop();
    const config = join(server.dataDir, "config.json"), saved = JSON.parse(readFileSync(config, "utf8"));
    writeFileSync(config, JSON.stringify({ ...saved, features: { ...saved.features, singleLine: true } }));
    await server.start();
    for (const level of levels) await say(bots[level], "HELLO");
    await expect.poll(() => demands().map(({ status }) => status), { timeout: 60_000 }).toEqual(["done", "done", "done", "done"]);

    await server.stop();
    const due = {} as Record<typeof levels[number], string>;
    offline((store) => {
      for (const level of levels) {
        const { id: _id, version: _version, createdAt: _created, updatedAt: _updated, closedAt: _closed, ...base } = demands().find(({ owner }) => owner === bots[level].id)!, at = Date.now() - 60_000;
        const made = store.insert({ ...base, title: `DUE-${level}`, status: "active", owes: "bot", reason: null, nextCheckAt: at, idleWakes: 0, evidence: "" }, { kind: "opened", at, by: { kind: "server" } });
        store.addRun(made.id, `opened-${made.id}`, bots[level].threadId);
        due[level] = made.id;
      }
    });
    await server.start();

    const one = (level: typeof levels[number]) => demands().find(({ id }) => id === due[level])!;
    for (const level of levels) await expect.poll(() => one(level), { timeout: 60_000 }).toMatchObject({ status: "authorization", owes: "person" });
    await expect.poll(() => evidence().filter(({ planKey }) => planKey?.endsWith("-1")).length, { timeout: 40_000 }).toBe(4);
    expect(await cards()).toEqual([]);
    expect(pendings().map(({ demands: of, tool, state, expiresAt }) => [of, tool, state, expiresAt]).sort()).toEqual(
      ([["ask", "trigger"], ["edits", "Bash"], ["auto", "Bash"], ["full", "trigger"]] as const).map(([level, tool]) => [[due[level]], tool, "waiting", undefined]).sort());
    expect(readFileSync(pendingFile, "utf8")).not.toContain("Summarize the queue.");
    expect([approval("edits-1")?.behavior, approval("auto-1")?.behavior]).toEqual(["deny", "deny"]);
    expect(await routines()).toEqual([]);
    expect(JSON.stringify(await api(`/api/threads/${bots.ask.threadId}/messages?limit=100`))).toContain("Waiting for a yes: trigger");

    // The answer, as `authorize` leaves it, with the server off: what waits is still there when it is back.
    await server.stop();
    const kept = JSON.parse(readFileSync(pendingFile, "utf8")) as { pending: PendingAction[] };
    const answers = new Map([[due.ask, "allowed"], [due.edits, "allowed"], [due.auto, "refused"]] as const);
    for (const pending of kept.pending) { const state = answers.get(pending.demands![0]!); if (state) pending.state = state; }
    writeFileSync(pendingFile, JSON.stringify(kept));
    offline((store) => { for (const id of answers.keys()) store.update(id, store.get(id)!.version, { status: "active", owes: "bot", nextCheckAt: Date.now() - 1 }, { kind: "authorized", at: Date.now(), by: { kind: "person", ref: one("ask").person! } }); });
    await server.start();

    await expect.poll(() => evidence().filter(({ planKey }) => planKey?.endsWith("-2")).length, { timeout: 60_000 }).toBe(3);
    expect(await routines(), "the one they said yes to, once").toEqual(["Brief one"]);
    expect([approval("edits-2")?.behavior, approval("auto-2")?.behavior]).toEqual(["allow", "deny"]);
    expect(await cards()).toEqual([]);
    await expect.poll(() => one("ask"), { timeout: 20_000 }).toMatchObject({ status: "authorization" });
    await expect.poll(() => [one("edits").status, one("auto").status], { timeout: 20_000 }).toEqual(["done", "done"]);

    // With the person there, the same bot asks on a card, as always.
    await say(bots.ask, "PERSON-HERE");
    await expect.poll(async () => (await cards()).filter((message) => message.card.requestId).length, { timeout: 40_000 }).toBe(1);
    expect(readFileSync(server.logPath, "utf8")).not.toMatch(/demands:|demand not/);
  } finally {
    await server.close();
  }
}, hostTimeout(300_000));
