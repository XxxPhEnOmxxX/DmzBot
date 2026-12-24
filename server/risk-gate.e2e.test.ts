import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";

const READ_DATA = { server: "data", tool: "data_sql", arguments: { sql: "SELECT 1 AS one" } };
const NEW_ROUTINE = { tool: "trigger", arguments: { action: "create", when: "schedule", name: "Morning brief", instructions: "Summarize the queue.", schedule: { type: "weekly", time: "09:00", weekdays: ["monday"] } } };
const NEW_SKILL = { tool: "skill_manage", arguments: { action: "create", source: "conversation", skill_md: "---\nname: filing\ndescription: File the sheets.\n---\n\nPut each sheet in its folder.\n" } };

async function setup() {
  const session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true });
  const api = async (path: string, body?: unknown, method = "POST"): Promise<any> => (await session.api!(method, path, body)).body;
  const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  const bot = (await cli("new-bot", "--name", "Clive")).bot;
  await api(`/api/bots/${bot.id}`, { approvalMode: "full" }, "PATCH");
  const run = async (steps: unknown[], text: string, ends = "settled") => {
    writeFileSync(join(session.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps, reply: "Done" } }));
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
    expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe(ends);
  };
  /** The change cards of the conversation, and whether each still waits on the person. */
  const cards = async () => ((await api(`/api/threads/${bot.activeTaskId}/messages`, undefined, "GET")).messages as Array<any>)
    .filter((message) => message.card?.routineRequest || message.card?.skillRequest)
    .map((message) => ({ kind: message.card.routineRequest ? "routine" : "skill", waiting: !message.card.answered && message.card.options.length > 0 }));
  return { session, run, cards };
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
    await f.run([READ_DATA, NEW_ROUTINE, NEW_SKILL], "Read the sheet and set both up", "needs-user");
    expect(await f.cards()).toEqual([{ kind: "routine", waiting: true }, { kind: "skill", waiting: true }]);
  } finally { await f.session.close(); }
}, 90_000);
