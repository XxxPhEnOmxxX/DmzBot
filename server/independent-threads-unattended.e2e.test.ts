// Four rules of a bot's independent conversations that involve work nobody is watching or a shared bot setting, on the server
// mode (2026-12-18-02): a detached routine keeps its engine, a Group keeps its profile model, two engines share a project
// folder, and an unattended task runs at the bot's level. The same walk on the local server stays in
// independent-threads-api.test.ts. Server design applied here: a routine or webhook has an author (ADR 0010, 0011 section 2.1);
// the person acts as the seeded owner.
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { type Socket } from "node:net";
import { afterEach, expect, it } from "vitest";

import { ask, claudeModels, launchGated, launched, ok, release, type Session } from "./testing/independent-fixture.ts";

let session: Session | undefined;
const sockets: Socket[] = [];
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  await session?.close();
  session = undefined;
});

async function start() {
  session = await launchGated();
  const models = await claudeModels(session);
  expect(models.length).toBeGreaterThanOrEqual(2);
  const api = session.api!;
  const botsList = async () => (await ok(api, "GET", "/api/bots")).bots as any[];
  const bot = async (botId: string) => (await botsList()).find((candidate) => candidate.id === botId);
  const task = async (botId: string, threadId: string) => (await bot(botId))?.tasks.find((item: any) => item.threadId === threadId);
  const create = async (name: string, model = models[0]!) =>
    (await ok(api, "POST", "/api/bots", { name, modelSelection: { instanceId: "claude", model } })).bot;
  return { api, models, bot, task, create, session: session! };
}

it("cancels a detached routine in the engine it started in after an idle sibling changes the bot's default", async () => {
  const { api, models, bot, task, create, session: s } = await start();
  const created = await create("Routine provider fixture");
  const selectedThread: string = created.threadId;
  const routine = await ok(api, "POST", "/api/routines", {
    name: "Captured routine provider", prompt: "ROUTINE_PROVIDER_OWNER", botId: created.id, runOn: "computer", enabled: false,
    schedule: { type: "daily", time: "10:00", weekdays: [1] },
  });
  const launchedRun = await ok(api, "POST", `/api/routines/${routine.routine.id}/run`);
  await launched(s, models[0]!);
  let runThread = "";
  await expect.poll(async () => {
    runThread = (await ok(api, "GET", "/api/routines")).runs.find((item: any) => item.id === launchedRun.run.id)?.threadId ?? "";
    return runThread;
  }, { timeout: 15_000 }).not.toBe("");
  expect(runThread).not.toBe(selectedThread);
  expect((await task(created.id, runThread))?.busy).toBe(true);

  // An idle sibling conversation moves the bot's default to the other model while the routine's engine still runs.
  const other = { instanceId: "claude", model: models[1]! };
  // Server design: with more than one thread, the bot-level PATCH asks for a thread (409), so the idle sibling does it.
  expect((await api("PATCH", `/api/bots/${created.id}`, { modelSelection: other })).status).toBe(409);
  await ok(api, "PATCH", `/api/bots/${created.id}/tasks/${selectedThread}`, { modelSelection: other, updateBotDefault: true });
  expect((await bot(created.id)).modelSelection).toMatchObject(other);
  expect((await task(created.id, runThread))?.busy).toBe(true);

  await ok(api, "POST", `/api/routine-runs/${launchedRun.run.id}/cancel`);
  await expect.poll(async () => (await task(created.id, runThread))?.busy, { timeout: 10_000 }).toBe(false);
  // As in the local walk, the run's task follows the new default once it is idle; the cancel still reached its running engine.
  expect((await task(created.id, runThread))?.modelSelection).toMatchObject(other);
  expect((await task(created.id, selectedThread))?.modelSelection).toMatchObject(other);
  expect((await bot(created.id)).modelSelection).toMatchObject(other);
}, 60_000);

it("keeps a Group's profile model fixed while it runs, with idle task settings free, until it stops", async () => {
  const { api, models, bot, task, create, session: s } = await start();
  const created = await create("Group model fixture");
  const threadId: string = created.threadId;
  const { group } = await ok(api, "POST", "/api/groups", { name: "Captured Group provider", memberIds: [created.id] });
  await ok(api, "PATCH", `/api/groups/${group.id}/setup`, {
    action: "complete", cwd: null, bulletin: "", defaultResponder: { kind: "member", botId: created.id },
  });
  await ok(api, "POST", `/api/groups/${group.id}/messages`, { text: "GROUP_MODEL_OWNER" });
  await launched(s, models[0]!);

  const selection = { instanceId: "claude", model: models[1]! };
  // The idle task of the same bot is free to change its own model while the Group runs...
  await ok(api, "PATCH", `/api/bots/${created.id}/tasks/${threadId}`, { modelSelection: selection });
  // ...but the profile's model is fixed, by each of the three ways to change it.
  expect((await api("PATCH", `/api/bots/${created.id}/model`, selection)).status).toBe(409);
  expect((await api("PATCH", `/api/bots/${created.id}`, { modelSelection: selection })).status).toBe(409);
  expect((await api("PATCH", `/api/bots/${created.id}/tasks/${threadId}`, { modelSelection: selection, updateBotDefault: true })).status).toBe(409);
  expect((await task(created.id, threadId))?.modelSelection).toMatchObject(selection);
  expect((await bot(created.id)).modelSelection.model).toBe(models[0]);

  await ok(api, "POST", `/api/groups/${group.id}/interrupt`, {});
  await expect.poll(async () => (await bot(created.id)).busy, { timeout: 15_000 }).toBe(false);
  await ok(api, "PATCH", `/api/bots/${created.id}/tasks/${threadId}`, { modelSelection: selection, updateBotDefault: true });
  expect((await bot(created.id)).modelSelection).toMatchObject(selection);
}, 60_000);

it("runs a second engine of the same bot in the selected project folder while the first one runs", async () => {
  const { api, models, task, create, session: s } = await start();
  const created = await create("Shared project fixture");
  const taskA: string = created.threadId;
  const cwd = join(s.info.dataDir, "selected-project");
  mkdirSync(cwd);
  // ADR 0011 section 2.1 item 4 makes the working folder follow the turn's audience; this records what the server does with
  // a project folder the owner picks inside the data folder.
  const picked = await api("PATCH", `/api/bots/${created.id}`, { cwd });
  expect({ status: picked.status, body: picked.body }, "the folder choice").toMatchObject({ status: 200 });

  await ok(api, "POST", `/api/bots/${created.id}/messages`, { threadId: taskA, text: "PROJECT_A" });
  expect((await launched(s, models[0]!)).env.DMZ_FIXTURE_CWD).toBe(realpathSync(cwd));
  const taskB: string = (await ok(api, "POST", `/api/bots/${created.id}/tasks`, { title: "Project sibling" })).task.threadId;
  await ok(api, "PATCH", `/api/bots/${created.id}/tasks/${taskB}`, { modelSelection: { instanceId: "claude", model: models[1]! } });
  await ok(api, "POST", `/api/bots/${created.id}/messages`, { threadId: taskB, text: "PROJECT_B_PARALLEL" });
  expect((await launched(s, models[1]!)).env.DMZ_FIXTURE_CWD).toBe(realpathSync(cwd));
  expect((await task(created.id, taskA))?.busy).toBe(true);
  expect((await task(created.id, taskB))?.busy).toBe(true);
  expect(JSON.stringify((await ok(api, "GET", `/api/threads/${taskB}/messages?limit=50`)).messages)).not.toContain("project folder");
  await ok(api, "POST", `/api/bots/${created.id}/interrupt`, { threadId: taskA });
  await ok(api, "POST", `/api/bots/${created.id}/interrupt`, { threadId: taskB });
}, 60_000);

it("runs a webhook's unattended task at the bot's own level, answering with a no what would card, while a sibling runs with the person", async () => {
  const { api, models, task, create, session: s } = await start();
  const created = await create("Unattended fixture");
  await ok(api, "PATCH", `/api/bots/${created.id}`, { approvalMode: "auto" });
  const hook = await ok(api, "POST", "/api/webhooks", { name: "Fixture event", prompt: "UNATTENDED_ONLY", botId: created.id, runOn: "computer" });
  // Without a mandate the engine is started at its asking level: this one leaves commands to the bot's own.
  await ok(api, "PUT", `/api/automations/${hook.webhook.id}/mandate`, { classes: [], native: "free", outside: "refuse" });
  const delivered = await fetch(hook.credential.url, {
    method: "POST", body: "{}", headers: { "content-type": "application/json", authorization: `Bearer ${hook.credential.secret}` },
  });
  expect(delivered.status).toBe(202);
  const { runId } = await delivered.json() as { runId: string };
  let unattended = "";
  await expect.poll(async () => {
    unattended = (await ok(api, "GET", "/api/routines")).runs.find((run: any) => run.id === runId)?.threadId ?? "";
    return unattended;
  }, { timeout: 15_000 }).not.toBe("");
  const unattendedLaunch = await launched(s, models[0]!);

  const attended: string = (await ok(api, "POST", `/api/bots/${created.id}/tasks`, { title: "Attended sibling" })).task.threadId;
  await ok(api, "PATCH", `/api/bots/${created.id}/tasks/${attended}`, { modelSelection: { instanceId: "claude", model: models[1]! } });
  await ok(api, "POST", `/api/bots/${created.id}/messages`, { threadId: attended, text: "ATTENDED_ONLY" });
  const attendedLaunch = await launched(s, models[1]!);
  const mode = (launch: any) => launch.argv[launch.argv.indexOf("--permission-mode") + 1];
  expect(mode(unattendedLaunch)).toBe("auto");
  expect(mode(attendedLaunch)).toBe("auto");

  const answers = await ask(s, sockets, models[0]!, "unattended-permission");
  await expect.poll(() => answers.length, { timeout: 20_000 }).toBe(1);
  // No card waits where nobody is watching (2026-12-14-28): what needs a person's yes is answered with a no.
  expect(answers).toEqual([expect.objectContaining({ behavior: "deny", message: expect.stringContaining("nobody is watching this run") })]);
  const said = (await ok(api, "GET", `/api/threads/${unattended}/messages?limit=100`)).messages;
  expect(said.filter((message: any) => message.card?.requestId)).toEqual([]);
  expect((await task(created.id, attended))?.activity).toBe("working");
  await ok(api, "POST", `/api/bots/${created.id}/interrupt`, { threadId: attended });
  await ok(api, "POST", `/api/bots/${created.id}/interrupt`, { threadId: unattended });
  release(s, models[0]!);
  release(s, models[1]!);
}, 60_000);
