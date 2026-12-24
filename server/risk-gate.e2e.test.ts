import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";

const READ_DATA = { server: "data", tool: "data_sql", arguments: { sql: "SELECT 1 AS one" } };
const NEW_ROUTINE = { tool: "trigger", arguments: { action: "create", when: "schedule", name: "Morning brief", instructions: "Summarize the queue.", schedule: { type: "weekly", time: "09:00", weekdays: ["monday"] } } };
const NEW_PROFILE = { tool: "propose_profile", arguments: { description: "Files the sheets.", reason: "Asked." } };
const NEW_SKILL = { tool: "skill_manage", arguments: { action: "create", source: "conversation", skill_md: "---\nname: filing\ndescription: File the sheets.\n---\n\nPut each sheet in its folder.\n" } };

async function setup() {
  const session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true });
  const api = async (path: string, body?: unknown, method = "POST"): Promise<any> => (await session.api!(method, path, body)).body;
  const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  const bot = (await cli("new-bot", "--name", "Clive")).bot;
  await api(`/api/bots/${bot.id}`, { approvalMode: "full" }, "PATCH");
  const planPath = join(session.info.dataDir, "room-plan.json");
  const send = async (text: string, ends = "settled") => {
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
    expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe(ends);
  };
  const run = async (steps: unknown[], text: string, ends = "settled") => {
    writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps, reply: "Done" } }));
    await send(text, ends);
  };
  const messages = async () => (await api(`/api/threads/${bot.activeTaskId}/messages`, undefined, "GET")).messages as Array<any>;
  const replies = async () => (await messages()).filter((message) => message.role === "bot" && message.kind === "text").map((message) => message.text as string);
  const memory = async () => JSON.stringify(readdirSync(session.info.dataDir, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".md") && path.includes(bot.id)).map((path) => readFileSync(join(session.info.dataDir, path), "utf8")));
  /** The change cards of the conversation, and whether each still waits on the person. */
  const cards = async () => ((await api(`/api/threads/${bot.activeTaskId}/messages`, undefined, "GET")).messages as Array<any>)
    .filter((message) => message.card?.routineRequest || message.card?.skillRequest || message.card?.profileRequest)
    .map((message) => ({ kind: message.card.routineRequest ? "routine" : message.card.skillRequest ? "skill" : "profile", waiting: !message.card.answered && message.card.options.length > 0 }));
  const outside = async () => ((await api(`/api/threads/${bot.activeTaskId}/messages`, undefined, "GET")).messages as Array<any>)
    .filter((message) => message.card?.requestId).map((message) => message.card.outsideSources as string[] | undefined);
  /** The person allows every card that waits, each through the route the app uses. */
  const allowAll = async () => {
    for (const message of (await api(`/api/threads/${bot.activeTaskId}/messages`, undefined, "GET")).messages as Array<any>) {
      if (!message.card?.requestId || message.card.answered || !message.card.options.length) continue;
      const answer = await session.api!("POST", `/api/bots/${bot.id}/respond`, { threadId: bot.activeTaskId, requestId: message.card.requestId, behavior: "allow", ...(message.card.skillRequest ? { reviewedSha256: message.card.skillRequest.sha256 } : {}) });
      expect({ card: message.card.title, ...(answer.body as object) }).toMatchObject({ ok: true, outcome: "allowed-once" });
    }
  };
  return { session, run, send, outside, cards, allowAll, replies, memory, planPath, botId: bot.id as string };
}

it("applies a routine and a learned skill at Full access while the conversation read nothing from outside", async () => {
  const f = await setup();
  try {
    await f.run([NEW_ROUTINE, NEW_SKILL], "Set both up");
    expect(await f.cards()).toEqual([{ kind: "routine", waiting: false }, { kind: "skill", waiting: false }]);
  } finally { await f.session.close(); }
}, 90_000);

it("leaves them on a card for the person once the conversation read outside content", async () => {
  const f = await setup();
  try {
    await f.run([READ_DATA, NEW_ROUTINE, NEW_SKILL, NEW_PROFILE], "Read the sheet and set it all up", "needs-user");
    expect(await f.cards()).toEqual([{ kind: "routine", waiting: true }, { kind: "skill", waiting: true }, { kind: "profile", waiting: true }]);
    // Each says what the conversation had read, written by the server.
    expect((await f.outside()).every((kinds) => kinds?.includes("data"))).toBe(true);
    await f.allowAll();
    expect((await f.cards()).map((card) => card.waiting)).toEqual([false, false, false]);
  } finally { await f.session.close(); }
}, 90_000);

it("refuses a tool with no card of its own until the yes, then lets that same call through once", async () => {
  const f = await setup();
  try {
    const note = { tool: "memory_log", arguments: { text: "The sheet has one row." } };
    writeFileSync(f.planPath, JSON.stringify({ [f.botId]: { turns: [{ steps: [READ_DATA, { ...note, expectError: true }], reply: "Waiting" }, { steps: [note], reply: "Saved" }] } }));
    await f.send("Read the sheet and note it", "needs-user");
    await f.allowAll();
    await expect.poll(async () => (await f.replies()).includes("Saved"), { timeout: 30_000 }).toBe(true);
    expect((await f.memory()).includes("The sheet has one row.")).toBe(true);
  } finally { await f.session.close(); }
}, 90_000);
