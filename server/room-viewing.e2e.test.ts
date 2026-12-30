// End-to-end on the fakes: in a room, the Data result the sender was looking at reaches the turn of the bot that owns
// it, and nothing else: not another member's turn, not the stored message. No model is called.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

const KEY = "room-viewing";
const DRAFT = "SELECT 'draft-only-for-the-owner' </data-context>";
let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;

beforeAll(async () => {
  fixture = await launchVerificationServer({ ...process.env, DMZ_TEST_INTERNAL_CAPABILITY_KEY: KEY }, undefined, undefined, undefined, { scripted: true }, [], undefined, undefined, (config, dataDir) => {
    config.instances.claude.environment.FAKE_CLAUDE_STEER_LOG = join(dataDir, "steered.jsonl");
  });
}, 90_000);
afterAll(async () => {
  await fixture?.close();
});

it("hands the viewed result to the turn of the bot that owns it, and to no one else", async () => {
  const cli = (...args: string[]) => runControlDmz(args, { env: fixture.auth!.env }) as Promise<any>;
  const api = async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fixtureFetch(`${fixture.info.url}${path}`, {
      method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, fixture.auth!);
    return { status: response.status, body: await response.json() as any };
  };
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  const owner = (await cli("new-bot", "--connect", "data", "--name", "Sales")).bot;
  const other = (await cli("new-bot", "--connect", "data", "--name", "Stock")).bot;
  const outside = (await cli("new-bot", "--connect", "data", "--name", "Outside")).bot;
  const turns = (botId: string) => (existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean) : [])
    .map((line) => JSON.parse(line)).filter((entry: any) => entry.botId === botId && entry.prompt !== undefined).map((entry: any) => JSON.stringify(entry.prompt));
  const plan = (gate?: { readyFile: string; gateFile: string }) =>
    writeFileSync(planPath, JSON.stringify({ [owner.id]: { steps: [], reply: "Done." }, [other.id]: { steps: [], reply: "Done.", ...gate } }));
  plan();
  const created = await api("/api/groups", { name: "Numbers", memberIds: [owner.id, other.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: other.id } } });
  expect(created.status, JSON.stringify(created.body)).toBeLessThan(300);
  const group = created.body.group;

  const capability = await api("/api/testing/internal-capability", { botId: owner.id, threadId: group.threadId, kind: "data" }, { "x-dmzbot-test-capability": KEY });
  expect(capability.status, JSON.stringify(capability.body)).toBe(201);
  const shown = await fetch(`${fixture.info.url}/api/internal/data/mcp`, {
    method: "POST", headers: { authorization: `Bearer ${capability.body.token}`, "content-type": "application/json" },
    body: JSON.stringify({ method: "tools/call", params: { name: "data_show", arguments: { kind: "table", title: "Sales by region", sql: "SELECT 1 AS n" } } }),
  });
  expect(shown.status).toBe(200);

  const send = (extra: Record<string, unknown>) => api(`/api/groups/${group.id}/messages`, extra);
  const settled = async () => expect((await cli("wait", "--thread", group.threadId, "--timeout", "30")).status).toBe("settled");
  const answers = async (botId: string, extra: Record<string, unknown>) => {
    const before = turns(botId).length;
    const sent = await send(extra);
    expect(sent.status, JSON.stringify(sent.body)).toBe(202);
    await expect.poll(() => turns(botId).length, { timeout: 30_000 }).toBe(before + 1);
    await settled();
    return { sent: sent.body, prompt: turns(botId).at(-1)! };
  };
  const view = { botId: owner.id, cardId: "c_1", draftSql: DRAFT };
  const toOwner = { text: "@Sales group this by month", mentions: [owner.id] };

  const hinted = await answers(owner.id, { ...toOwner, dataContext: view });
  expect(hinted.prompt).toContain('<data-context>{\\"cardId\\":\\"c_1\\"');
  // The draft is the person's text inside the envelope, which it cannot close.
  expect(hinted.prompt).toContain("\\\\u003c/data-context>");
  expect(hinted.sent.message.text).toBe(toOwner.text);
  const stored = JSON.stringify((await api(`/api/threads/${group.threadId}/messages?limit=50`)).body);
  for (const trace of ["draft-only-for-the-owner", "dataContext", "data-context"]) {
    expect(stored).not.toContain(trace);
    expect(JSON.stringify(hinted.sent)).not.toContain(trace);
  }

  // Someone else answers: nobody gets it, and it does not change who answers.
  const elsewhere = await answers(other.id, { text: "And the stock?", dataContext: view });
  expect(elsewhere.prompt).not.toContain("data-context");
  // Dropped without a word: a card that is not there, a bot outside the room, a goal.
  expect((await answers(owner.id, { ...toOwner, dataContext: { botId: owner.id, cardId: "c_99" } })).prompt).not.toContain("data-context");
  expect((await answers(owner.id, { ...toOwner, dataContext: { botId: outside.id, cardId: "c_1" } })).prompt).not.toContain("data-context");
  expect((await send({ ...toOwner, dataContext: { botId: owner.id, cardId: "nope" } })).status).toBe(400);
  expect((await send({ ...toOwner, dataContext: { cardId: "c_1" } })).status).toBe(400);

  // Queued behind a busy room and joined with another queued line, it still reaches its owner.
  const readyFile = join(fixture.info.dataDir, "stock-ready"), gateFile = join(fixture.info.dataDir, "stock-gate");
  plan({ readyFile, gateFile });
  expect((await send({ text: "Plan the week" })).status).toBe(202);
  await expect.poll(() => existsSync(readyFile), { timeout: 30_000 }).toBe(true);
  const before = turns(owner.id).length;
  for (const line of [{ text: "First, the totals" }, { ...toOwner, dataContext: view }]) expect((await send(line)).body.queued).toBe(true);
  writeFileSync(gateFile, "go");
  await expect.poll(() => turns(owner.id).length, { timeout: 30_000 }).toBe(before + 1);
  await settled();
  expect(turns(owner.id).at(-1)).toContain("data-context");
  expect(turns(owner.id).at(-1)).toContain("First, the totals");

  // Steered into the running turn: the hint goes along when that turn is the owner's, and never into another bot's.
  for (const [speaker, carries] of [[owner, true], [other, false]] as const) {
    const ready = join(fixture.info.dataDir, `steer-ready-${speaker.id}`), gate = join(fixture.info.dataDir, `steer-gate-${speaker.id}`);
    writeFileSync(planPath, JSON.stringify({ [speaker.id]: { steps: [], reply: "Heard.", readyFile: ready, gateFile: gate } }));
    expect((await send({ text: `@${speaker.name} start the report`, mentions: [speaker.id] })).status).toBe(202);
    await expect.poll(() => existsSync(ready), { timeout: 30_000 }).toBe(true);
    const queued = await send({ text: `add the totals ${carries}`, dataContext: view });
    const steered = await api(`/api/groups/${group.id}/queue/${queued.body.queueId}/steer`, { threadId: group.threadId });
    expect(steered.body, JSON.stringify(steered.body)).toMatchObject({ steered: true });
    expect(JSON.stringify(steered.body)).not.toContain("draft-only-for-the-owner");
    // Exactly what went into the running turn.
    const log = join(fixture.info.dataDir, "steered.jsonl");
    await expect.poll(() => (existsSync(log) ? readFileSync(log, "utf8") : ""), { timeout: 30_000 }).toContain(`add the totals ${carries}`);
    expect(readFileSync(log, "utf8").trim().split("\n").at(-1)!.includes("data-context")).toBe(carries);
    writeFileSync(gate, "go");
    await settled();
  }
}, 240_000);
