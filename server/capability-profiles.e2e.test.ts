// End to end on a disposable server and the real agents proxy: editing a profile reaches the new conversations of every
// bot of it, an exception stands, and an open conversation stays on its engine.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { EVERYTHING } from "./testing/bot-with-everything.ts";

let session: Awaited<ReturnType<typeof launchVerificationServer>>;
beforeAll(async () => { session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true }); }, 120_000);
afterAll(async () => { await session?.close(); });

async function api(method: string, path: string, body?: unknown): Promise<any> {
  const response = await fixtureFetch(session.info.url + path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { "content-type": "application/json" } }, session.auth!);
  const answer = await response.json() as any;
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(answer)}`);
  return answer;
}
const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
/** It has it all: the profile alone says what is off. */
const newBot = async (name: string) => { const { bot } = await cli("new-bot", "--connect", EVERYTHING.join(","), "--name", name); await api("PATCH", `/api/bots/${bot.id}`, { computer: "off" }); return bot; };
const newTask = async (botId: string) => (await api("POST", `/api/bots/${botId}/tasks`, { title: "Another" })).task.threadId as string;

/** One turn: the tools listed to it and the engine it ran on. */
async function turn(botId: string, task: string) {
  const planPath = join(session.info.dataDir, "room-plan.json"), evidencePath = `${planPath}.evidence.jsonl`;
  const rows = () => (existsSync(evidencePath) ? readFileSync(evidencePath, "utf8").trim().split("\n").filter(Boolean) : []).map((line) => JSON.parse(line)).filter((row: any) => row.botId === botId);
  const before = rows().length;
  writeFileSync(planPath, JSON.stringify({ [botId]: { steps: [], reply: "Done." } }));
  await cli("send", "--bot", botId, "--task", task, "--text", "Hello.");
  expect((await cli("wait", "--bot", botId, "--task", task, "--timeout", "30")).status).toBe("settled");
  expect(rows().length).toBe(before + 1);
  const launch = JSON.parse(readFileSync(session.fixtureDumpPath, "utf8"));
  return { tools: rows().at(-1).evidence[0].result.tools.map((tool: any) => tool.name) as string[], pid: launch.pid as number, stable: launch.systemPromptFile as string };
}

it("changes the new conversations of all its bots, not the open ones, and leaves a bot's exception alone", async () => {
  const lia = await newBot("Lia"), otto = await newBot("Otto");
  await turn(lia.id, lia.activeTaskId);
  const open = await turn(lia.id, lia.activeTaskId);
  expect(open.tools).toEqual(expect.arrayContaining(["trigger", "show_html", "show_widget"]));

  await api("PATCH", `/api/bots/${lia.id}`, { capabilityProfile: "support" });
  await api("PATCH", `/api/bots/${otto.id}`, { capabilityProfile: "support", toolsOn: ["automations"] });
  expect(await turn(lia.id, lia.activeTaskId), "the bot got a profile").toEqual(open);
  const liaNew = await newTask(lia.id), first = await turn(lia.id, liaNew), kept = await turn(otto.id, await newTask(otto.id));
  for (const gone of ["trigger", "show_html"]) expect(first.tools).not.toContain(gone);
  expect(first.tools).toEqual(expect.arrayContaining(["show_widget", "memory_update", "coordinate_bots"]));
  expect(first.stable).toContain("Turned off for you: Data and extraction, Pages and apps, Routines and waits,");
  expect(kept.tools).toContain("trigger");
  expect(kept.tools).not.toContain("show_html");

  await api("PATCH", "/api/capability-profiles/support", { off: ["cards", "automations"] });
  expect(await turn(lia.id, lia.activeTaskId), "the profile changed").toEqual(open);
  expect((await turn(lia.id, liaNew)).tools).toEqual(first.tools);
  const liaAfter = await turn(lia.id, await newTask(lia.id)), ottoAfter = await turn(otto.id, await newTask(otto.id));
  for (const { tools } of [liaAfter, ottoAfter]) { expect(tools).toContain("show_html"); expect(tools).not.toContain("show_widget"); }
  expect(liaAfter.tools).not.toContain("trigger");
  expect(ottoAfter.tools).toContain("trigger");
}, 240_000);
