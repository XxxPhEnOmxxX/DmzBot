// A teammate's consult or notice on the receiving bot's light model (ADR 0018), through the scripted fake Claude CLI.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";

type Fixture = Awaited<ReturnType<typeof setUp>>;

async function setUp(session: Awaited<ReturnType<typeof launchVerificationServer>>) {
  const api = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<any> => {
    const answer = await session.api!(method, path, body);
    if (answer.status >= 300) throw Object.assign(new Error(`${answer.status} ${JSON.stringify(answer.body)}`), { status: answer.status, body: answer.body });
    return answer.body;
  };
  const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  const writer = (await cli("new-bot", "--connect", "teamwork", "--name", "Redatora")).bot;
  const counter = (await cli("new-bot", "--connect", "teamwork", "--name", "Contador")).bot;
  const own = counter.modelSelection.model as string;
  const claude = (await api("/api/instances")).instances.find((one: any) => one.instanceId === "claude");
  const light = (claude.models.options as Array<{ id: string }>).map((option) => option.id).find((id) => id !== own)!;
  const other = (claude.models.options as Array<{ id: string }>).map((option) => option.id).find((id) => id !== own && id !== light)!;
  const planPath = join(session.info.dataDir, "room-plan.json");
  const plan: Record<string, any> = {};
  const evidence = (): any[] => existsSync(`${planPath}.evidence.jsonl`)
    ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  const counterTurns = () => evidence().filter((turn) => turn.botId === counter.id);
  const tasks = async (): Promise<any[]> => (await api("/api/bots")).bots.find((bot: any) => bot.id === counter.id).tasks;
  const messages = async (threadId: string): Promise<any[]> => (await api(`/api/threads/${threadId}/messages`)).messages;
  /** The writer sends one coordinate_bots call; the counter's turn answers; the receipt the writer got comes back. */
  const send = async (args: Record<string, unknown>, answer: string, steps?: { tool: string; arguments: Record<string, unknown> }[]) => {
    const before = counterTurns().length;
    plan[writer.id] = { steps: [{ arguments: { bot_ids: [counter.id], ...args } }], reply: "Sent", resumeReply: "Got it" };
    plan[counter.id] = { reply: answer, ...(steps ? { steps } : {}) };
    writeFileSync(planPath, JSON.stringify(plan));
    await cli("send", "--bot", writer.id, "--task", writer.activeTaskId, "--text", `Ask Contador: ${String(args.message)}`);
    await expect.poll(() => counterTurns().length, { timeout: 20_000 }).toBe(before + 1);
    await cli("wait", "--bot", writer.id, "--task", writer.activeTaskId, "--timeout", "30");
    const sent = evidence().filter((turn) => turn.botId === writer.id).flatMap((turn) => turn.evidence ?? [])
      .filter((entry: any) => entry.step?.arguments?.message === args.message).at(-1)?.response.result;
    return { turn: counterTurns().at(-1), receipt: JSON.parse(sent.content[0].text) };
  };
  const plays = (value: Record<string, unknown>) => writeFileSync(join(session.info.dataDir, "model-plays.json"), JSON.stringify(value));
  return { session, plays, api, cli, writer, counter, own, light, other, send, tasks, messages };
}

/** `plays`: what the fake CLI does to a turn on a given model, read at each turn. */
const fixture = (test: (f: Fixture) => Promise<void>) => async () => {
  const session = await launchVerificationServer(process.env, undefined, undefined, undefined, { scripted: true }, [], undefined, undefined, (config, dataDir) => {
    config.instances.claude.environment.FAKE_CLAUDE_MODEL_PLAYS = join(dataDir, "model-plays.json");
  });
  try { await test(await setUp(session)); } finally { await session.close(); }
};

it("sends a consult as today while the bot leaves the light model off, or the instance has none", fixture(async (f) => {
  await f.api("/api/instances/claude", { lightModel: f.light }, "PATCH");
  const off = await f.send({ message: "VAT rate?", consult: true }, "23%");
  expect(off.turn.model).toBe(f.own);
  expect(JSON.stringify(off.receipt)).not.toContain("runs on");
  expect((await f.tasks()).find((task) => task.threadId === off.turn.threadId).openedBy.kind).toBe("work");
  await f.api(`/api/bots/${f.counter.id}`, { lightPeerTurns: true }, "PATCH");
  await f.api("/api/instances/claude", { lightModel: null }, "PATCH");
  const none = await f.send({ message: "VAT rate again?", consult: true }, "23%");
  expect(none.turn.threadId).toBe(off.turn.threadId);
  expect(none.turn.model).toBe(f.own);
  expect((await f.tasks()).filter((task) => task.openedBy?.kind === "consult")).toEqual([]);
}), 120_000);

it("runs consults and standing notices on the light model in one consult conversation, apart from the work", fixture(async (f) => {
  const work = await f.send({ message: "Draft the Q3 ledger summary." }, "Ledger drafted");
  await f.api(`/api/bots/${f.counter.id}`, { lightPeerTurns: true }, "PATCH");
  await f.api("/api/instances/claude", { lightModel: f.light }, "PATCH");

  const first = await f.send({ message: "Which VAT rate applies?", consult: true }, "23%");
  expect(first.turn.model).toBe(f.light);
  expect(first.turn.threadId).not.toBe(work.turn.threadId);
  expect(first.receipt.receipts[0].detail).toContain(`runs on`);
  const consult = (await f.tasks()).find((task) => task.threadId === first.turn.threadId);
  expect(consult.openedBy).toMatchObject({ kind: "consult", botId: f.writer.id, threadId: f.writer.activeTaskId });
  expect(consult.modelSelection).toMatchObject({ instanceId: "claude", model: f.light });
  expect((await f.messages(first.turn.threadId)).some((message) => JSON.stringify(message).includes("Q3 ledger"))).toBe(false);

  const second = await f.send({ message: "And for exports?", consult: true, model_tier: "light" }, "0%");
  expect(second.turn.threadId).toBe(first.turn.threadId);
  const notice = await f.send({ message: "The deadline moved to Friday.", reply: "none" }, "Noted");
  expect(notice.turn.threadId).toBe(first.turn.threadId);
  expect(notice.turn.model).toBe(f.light);

  const asked = await f.send({ message: "Which VAT rate on your own model?", consult: true, model_tier: "default" }, "23%");
  expect(asked.turn.threadId).toBe(work.turn.threadId);
  expect(asked.turn.model).toBe(f.own);
  expect(JSON.stringify(asked.receipt)).not.toContain("runs on");

  await f.api("/api/instances/claude", { lightModel: f.other }, "PATCH");
  const moved = await f.send({ message: "Still 23%?", consult: true }, "Yes");
  expect(moved.turn.threadId).not.toBe(first.turn.threadId);
  expect(moved.turn.model).toBe(f.other);
  const old = (await f.tasks()).find((task) => task.threadId === first.turn.threadId);
  expect(old.closedBy).toBeTruthy();
  expect(old.modelSelection.model).toBe(f.light);
}), 240_000);

const context = (turn: any) => `${turn.system}\n${JSON.stringify(turn.prompt)}`;
const OWN_NOTES = "it has its own notes, loaded here and in no other conversation";
const NOTICE_NEWS = "memory_update here saves to MEMORY.md";

it("keeps what a notice brings in the bot's own memory, whichever scope the light model picks, and as before with the light model off", fixture(async (f) => {
  const everywhere = async () => (await f.api(`/api/bots/${f.counter.id}/memory/mine/file?path=MEMORY.md`)).text;
  const notes = async (threadId: string) => (await f.api(`/api/bots/${f.counter.id}/memory/thread/${threadId}`)).text;
  const save = (text: string, scope?: string) => ({ tool: "memory_update", arguments: { action: "append", text, ...(scope ? { scope } : {}) } });
  const today = await f.send({ message: "The December deadline moved.", reply: "none" }, "Noted", [save("December closes on the 10th")]);
  expect(today.turn.model).toBe(f.own);
  expect(context(today.turn)).toContain(OWN_NOTES);
  expect(context(today.turn)).not.toContain(NOTICE_NEWS);
  expect(await notes(today.turn.threadId)).toContain("December closes on the 10th");
  expect(await everywhere()).not.toContain("December");

  await f.api(`/api/bots/${f.counter.id}`, { lightPeerTurns: true }, "PATCH");
  await f.api("/api/instances/claude", { lightModel: f.light }, "PATCH");
  const notice = await f.send({ message: "The January deadline moved to the 20th.", reply: "none" }, "Noted", [
    save("Writer said the January deadline is the 20th", "thread"), save("Writer said the January budget is 3,700"),
  ]);
  expect(notice.turn.model).toBe(f.light);
  expect(await everywhere()).toContain("the January deadline is the 20th");
  expect(await everywhere()).toContain("the January budget is 3,700");
  expect(await notes(notice.turn.threadId)).toBe("");
  expect(context(notice.turn)).toContain(NOTICE_NEWS);
  expect(context(notice.turn)).not.toContain(OWN_NOTES);
  const work = await f.send({ message: "Draft the January summary." }, "Drafted");
  expect(context(work.turn)).toContain(OWN_NOTES);
  expect(context(work.turn)).not.toContain(NOTICE_NEWS);
}), 180_000);

it("never lets memory upkeep read a consult conversation, even one the person wrote in", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "dmz-light-upkeep-")), routes = join(scratch, "routes.json"), log = join(scratch, "learner.jsonl");
  writeFileSync(routes, JSON.stringify({ [CAPTURE_MARKER]: "[]" }));
  const session = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_TEXT_LOG: log }, undefined, undefined, undefined, { scripted: true });
  const learned = () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter((line) => line.includes("assistant named Contador")).join("\n") : "";
  try {
    const f = await setUp(session);
    await f.api("/api/config", { memory: { captureQuietMs: 1_000 } }, "PUT");
    await f.api(`/api/bots/${f.counter.id}`, { lightPeerTurns: true }, "PATCH");
    await f.api("/api/instances/claude", { lightModel: f.light }, "PATCH");
    const say = async (threadId: string, text: string) => {
      await f.cli("send", "--bot", f.counter.id, "--task", threadId, "--text", text);
      await f.cli("wait", "--bot", f.counter.id, "--task", threadId, "--timeout", "30");
    };
    const { threadId } = (await f.send({ message: "Which VAT rate applies?", consult: true }, "23%")).turn;
    await say(threadId, "Zanzibar is my remark in the consult conversation.");
    const notice = await f.send({ message: "Quokka is the new deadline.", reply: "none" }, "Quokka noted");
    expect(notice.turn.threadId).toBe(threadId);
    writeFileSync(join(session.info.dataDir, "room-plan.json"), JSON.stringify({ [f.counter.id]: { reply: "Fine" } }));
    await say(f.counter.activeTaskId, "Wombat is my remark in the main conversation.");
    await expect.poll(learned, { timeout: 20_000 }).toContain("Wombat");
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect(/Zanzibar|Quokka/.exec(learned())?.[0]).toBeUndefined();
  } finally {
    await session.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 180_000);

/** Both turned on, then one consult whose light turn does not run; what the conversation shows, and where the next one goes. */
async function fallsBack(f: Fixture) {
  await f.api(`/api/bots/${f.counter.id}`, { lightPeerTurns: true }, "PATCH");
  await f.api("/api/instances/claude", { lightModel: f.light }, "PATCH");
  const first = await f.send({ message: "Which VAT rate applies?", consult: true }, "23%");
  expect(first.turn.model).toBe(f.own);
  const consult = (await f.tasks()).find((task) => task.threadId === first.turn.threadId);
  expect(consult).toMatchObject({ openedBy: { kind: "consult" }, modelSelection: { model: f.light } });
  expect(consult.closedBy).toBeTruthy();
  const rows = await f.messages(first.turn.threadId);
  expect(rows.filter((row) => row.role === "bot" && row.kind === "text" && row.from?.botId !== f.writer.id).map((row) => row.text)).toEqual(["23%"]);
  expect(rows.filter((row) => row.tool?.name?.includes("lighter model"))).toHaveLength(1);
  expect(rows.filter((row) => row.tool?.ok === false)).toEqual([]);
  const next = await f.send({ message: "And for exports?", consult: true }, "0%");
  expect(next.turn.model).toBe(f.own);
  expect((await f.tasks()).find((task) => task.threadId === next.turn.threadId).openedBy.kind).toBe("work");
  return (await f.api("/api/instances")).instances.find((one: any) => one.instanceId === "claude");
}

it("answers a consult once on the bot's own model when the light one is refused, until it is saved again", fixture(async (f) => {
  f.plays({ [f.light]: "refused" });
  expect(await fallsBack(f)).toMatchObject({ lightModel: f.light, lightModelRefused: true });
  f.plays({});
  await f.api("/api/instances/claude", { lightModel: f.light }, "PATCH");
  expect((await f.send({ message: "Light again?", consult: true }, "Yes")).turn.model).toBe(f.light);
}), 120_000);

it("does the same at the light model's own limit, with no refusal kept", fixture(async (f) => {
  f.plays({ [f.light]: { status: "rejected", rateLimitType: "seven_day_opus", resetsAt: Math.floor(Date.now() / 1000) + 3_600 } });
  expect(await fallsBack(f)).not.toHaveProperty("lightModelRefused");
}), 120_000);

it("does not repeat a turn that already answered when the light model's limit came, and holds that model", fixture(async (f) => {
  await f.api(`/api/bots/${f.counter.id}`, { lightPeerTurns: true }, "PATCH");
  await f.api("/api/instances/claude", { lightModel: f.light }, "PATCH");
  f.plays({ [f.light]: { status: "rejected", rateLimitType: "seven_day_opus", resetsAt: Math.floor(Date.now() / 1000) + 3_600, said: "Half" } });
  writeFileSync(join(f.session.info.dataDir, "room-plan.json"), JSON.stringify({
    [f.writer.id]: { steps: [{ arguments: { bot_ids: [f.counter.id], message: "Which VAT rate applies?", consult: true } }], reply: "Sent", resumeReply: "Got it" },
    [f.counter.id]: { reply: "Again" },
  }));
  await f.cli("send", "--bot", f.writer.id, "--task", f.writer.activeTaskId, "--text", "Ask Contador about VAT");
  const consults = async () => (await f.tasks()).filter((task) => task.openedBy?.kind === "consult");
  await expect.poll(async () => (await consults()).length, { timeout: 20_000 }).toBe(1);
  const { threadId } = (await consults())[0];
  const said = async () => (await f.messages(threadId)).filter((row) => row.role === "bot" && row.kind === "text" && row.from?.botId !== f.writer.id).map((row) => row.text);
  await expect.poll(said, { timeout: 20_000 }).toEqual(["Half"]);
  await f.cli("wait", "--bot", f.writer.id, "--task", f.writer.activeTaskId, "--timeout", "30");
  f.plays({});
  const next = await f.send({ message: "And for exports?", consult: true }, "0%");
  expect(next.turn.model).toBe(f.own);
  expect(next.turn.threadId).not.toBe(threadId);
  expect(await said()).toEqual(["Half"]);
  expect((await f.messages(threadId)).filter((row) => row.tool?.name?.includes("lighter model"))).toEqual([]);
}), 120_000);
