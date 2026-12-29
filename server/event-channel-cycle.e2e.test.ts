// The whole life of a subject in an entry channel, on a real server with a fake engine whose bots call the tool through
// their own MCP server: a bot passes it on, the next one keeps it, a failure and a question nobody answers go back to the
// flow, two bots passing it to each other stop at the limit, and only a turn of the channel, or the answer to a card one left, can return an event.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { FlowNode } from "../shared/event-channel.ts";
import { CHANNELS_DB_FILE } from "./event-channels/store.ts";
import { flowOf } from "./event-channels/testing/inside-world.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { WORK_LINES_DB_FILE } from "./work-lines/db.ts";
import { STATE_MARKER } from "./work-lines/session-state.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-channel-cycle-e2e-")), at = (name: string) => join(folder, name);
const pass = (team: string, summary: string) => [{ server: "agents", name: "channel_event", input: { type: "hand_over", fields: { team, summary } } }];
const ask = (bot: string, message: string) => [{ server: "agents", name: "coordinate_bots", input: { bot_ids: [bot], message } }];
/** What each turn does, by the first of these its newest message has. */
const CALLS = {
  "pass-the-crates": pass("south", "from-a-person"), "unsure-of-crates": [], "the-street-is-long": [], 'status: "doing"': [], "Veja o que falhou": [],
  "loop-to-south": pass("north", "loop-to-north"), "loop-to-north": pass("south", "loop-to-south"), "needs-a-part": [],
  "boxes-are-twelve": pass("south", "needs-a-part"), "chairs-are-four": pass("south", "from-a-person"), "from-a-person": [],
  "count-the-boxes": [{ name: "Bash", input: { command: "count boxes" }, hold: true }], "count-the-chairs": [],
  "ask-about-chairs": ask("Clerk", "count-the-chairs"), "pass-it-for-me": pass("south", "from-a-person"),
  "to-the-south": pass("south", "from-the-card"), "from-the-card": [], "mango-card": [],
  "mango-ask": ask("Counter", "count-the-boxes"), "mango-loop": pass("south", "loop-to-south"), mango: pass("south", "needs-a-part"),
  "crates-held": [{ name: "Bash", input: { command: "count crates" }, hold: true }],
};
const REPLIES = { "unsure-of-crates": "NEEDS INPUT: Which street is it?", "Veja o que falhou": "It failed there.\n\nNEEDS INPUT: Which street is it?", "mango-card": "NEEDS INPUT: Who takes it?", "count-the-boxes": "boxes-are-twelve", "count-the-chairs": "chairs-are-four" };
const FAILING = "claude-sonnet-5-6";
let server: IdentityServer, owner: string;
const bots: Record<string, string> = {};

const ok = async (method: string, path: string, body?: unknown) => {
  const answer = (await server.answer(method, path, owner, {}, body)) as { status: number; body: any };
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const until = <T>(look: () => T | Promise<T>) => vi.waitFor(look, { timeout: 60_000, interval: 100 });
const quiet = () => new Promise((resolve) => setTimeout(resolve, 3_000));
const messages = async (threadId: string): Promise<any[]> => (await ok("GET", `/api/threads/${threadId}/messages?limit=200`)).messages;
const asked = async (threadId: string): Promise<string[]> => (await messages(threadId)).filter(({ role, kind }) => role === "user" && kind === "text").map(({ text }) => text ?? "");
const file = <T>(use: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(join(dirname(server.dumpPath), CHANNELS_DB_FILE)); try { return use(db); } finally { db.close(); } };

async function channel(name: string) {
  const flow = flowOf((node) => { delete node("call").needs; node("gather").ms = 500; node("call").to.push({ value: "east", slot: "east-team" }); });
  const edits = [{ channel: { name } }, ...flow.nodes.map((node: FlowNode) => ({ add: node })), ...flow.links.map((link) => ({ link })), ...Object.entries({ "north-team": "North", "south-team": "South", "east-team": "Counter", backup: "North" }).map(([slot, bot]) => ({ slot, to: { bots: [bots[bot]] } }))];
  const { id } = (await ok("POST", "/api/event-channels", { edits })).channel as { id: string };
  const { secret } = await ok("POST", `/api/event-channels/${id}/secret`, { revision: 1, confirmed: true }) as { secret: string };
  await ok("POST", `/api/event-channels/${id}/state`, { to: "on", revision: 1, confirmed: true });
  let minute = 0;
  const post = async (order: string, more: object = {}, note?: string) => {
    const port = Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]) + 1, n = ++minute;
    const body = { event: "OrderChanged", eventId: `${name}-${n}`, sentAt: "2026-12-23T12:00:00Z", order: { id: order, status: "new", assigneeId: null, region: "north", updatedAt: new Date(Date.UTC(2026, 11, 23, 12, n)).toISOString(), ...more } };
    const { order: about, ...head } = body, sent = note === undefined ? body : { ...head, event: "NoteAdded", note: { text: note, createdAt: about.updatedAt, order: about } };
    expect((await fetch(`http://127.0.0.1:${port}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body: JSON.stringify(sent) })).status).toBe(202);
  };
  const threads = async (bot: string): Promise<{ threadId: string; busy?: boolean; closedBy?: unknown }[]> =>
    (await ok("GET", "/api/bots")).bots.find((one: any) => one.id === bots[bot]).tasks.filter((task: any) => task.title.startsWith(name));
  /** The only conversation this bot has in the channel, once it is idle after so many notices. */
  const talk = (bot: string, notices = 1) => until(async () => {
    const [one, ...rest] = await threads(bot);
    expect(rest).toEqual([]);
    expect(one?.busy ?? false).toBe(false);
    expect(await asked(one!.threadId)).toHaveLength(notices);
    return one!.threadId;
  });
  /** What came of each event from inside, in order. */
  const inside = () => file((db) => (db.prepare("SELECT signal, effect, why, slot FROM trail WHERE channel = ? AND signal IS NOT NULL ORDER BY rowid").all(id) as object[]).map((row) => ({ ...row })));
  /** Where the last event from outside went, whatever the rules said. */
  const outside = () => file((db) => ({ ...(db.prepare("SELECT slot FROM trail WHERE channel = ? AND signal IS NULL AND effect = 'wake' ORDER BY rowid DESC LIMIT 1").get(id) as { slot: string }) }).slot);
  return { id, post, threads, talk, inside, outside };
}

beforeAll(async () => {
  writeFileSync(at("calls.json"), JSON.stringify(CALLS));
  writeFileSync(at("replies.json"), JSON.stringify(REPLIES));
  server = await startIdentityServer({ FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_MODEL_PLAYS: at("plays.json"), FAKE_CLAUDE_RELEASE: at("release"), FAKE_CLAUDE_TEXT_ROUTES: at("texts.json"), FAKE_CLAUDE_TEXT_LOG: at("texts.jsonl") });
  owner = server.ownerCookie();
  for (const name of ["North", "South", "Counter", "Clerk"]) bots[name] = (await ok("POST", "/api/bots", withOnly({ name, visibility: "everyone" }, "teamwork"))).bot.id;
  await ok("PATCH", `/api/bots/${bots.South}`, { modelSelection: { instanceId: "claude", model: FAILING } });
}, 120_000);
afterAll(async () => { writeFileSync(at("release"), ""); await server?.stop(); if (existsSync(folder)) await removeTempDir(folder); });

it("goes from one bot to the next with what it said, and stays there", async () => {
  const one = await channel("Passed");
  await one.post("mango-1");
  const south = await one.talk("South"), [told] = await asked(south);
  expect(told).toContain('note: "needs-a-part"');
  expect(told).toContain('order (last known): "mango-1"');
  expect((await one.threads("North"))[0]!.closedBy).toBeTruthy();
  await one.post("mango-1", { status: "doing" });
  expect((await asked(await one.talk("South", 2)))[1]).toContain('status: "doing"');
  await one.talk("North");
  expect(one.inside()).toEqual([expect.objectContaining({ signal: "bot", effect: "wake", slot: "south-team" })]);
  expect(server.output()).not.toContain("needs-a-part");
}, 180_000);

it("hands the next bot the state of the session it came from, and the one before asks for nobody's words when it stops at a question", async () => {
  const one = await channel("Stated"), dataDir = dirname(server.dumpPath);
  writeFileSync(at("texts.json"), JSON.stringify({ [STATE_MARKER]: JSON.stringify({ goal: "Sort the papaya crates", done: ["Crates read"], pending: ["ring the depot"] }) }));
  try {
    await one.post("mango-8");
    const south = await one.talk("South"), [told] = await asked(south);
    expect(told).toContain("Another bot handed this over to you.");
    expect(told).toContain("Open: ring the depot");
    const north = await one.talk("North"), lines = new DatabaseSync(join(dataDir, WORK_LINES_DB_FILE));
    try {
      expect(lines.prepare("SELECT status, stale FROM states WHERE thread = ?").get(north)).toMatchObject({ status: "done", stale: 0 });
      expect(lines.prepare("SELECT came_from FROM sessions WHERE thread = ?").get(south)).toMatchObject({ came_from: north });
      // No text of a turn that ended at a question.
      const calls = () => readFileSync(at("texts.jsonl"), "utf8").split("\n").filter((line) => line.includes(STATE_MARKER) && line.includes("mango-card-9"));
      const other = await channel("Asking");
      await other.post("mango-card-9");
      const asking = await other.talk("North");
      await until(() => { expect(lines.prepare("SELECT status, blocked FROM states WHERE thread = ?").get(asking)).toMatchObject({ status: "waiting", blocked: "question" }); });
      expect(calls()).toEqual([]);
    } finally { lines.close(); }
    const booked = readdirSync(dataDir, { recursive: true, encoding: "utf8" }).filter((name) => /usage/.test(name) && name.endsWith(".jsonl")).map((name) => readFileSync(join(dataDir, name), "utf8")).join("\n");
    expect(booked).toMatch(/"threadId":"line-state-/);
    // The traces beside the ledger have no trigger. One notice is one turn, and the state asked for after it is none.
    const rows = booked.split("\n").filter(Boolean).map((line) => JSON.parse(line) as { threadId: string; turn?: true; trigger?: object }).filter((row) => row.trigger);
    expect(rows.filter((row) => row.threadId === south).map((row) => row.turn)).toEqual([true]);
    expect(rows.filter((row) => row.threadId.startsWith("line-state-")).every((row) => row.turn === undefined)).toBe(true);
  } finally { rmSync(at("texts.json"), { force: true }); }
}, 180_000);

it("goes back to the flow when the next bot fails, and closes when nobody answers what it is asked", async () => {
  const one = await channel("Failed");
  writeFileSync(at("plays.json"), JSON.stringify({ [FAILING]: "refused" }));
  try {
    await one.post("mango-2");
    const cards = async (): Promise<any[]> => (await Promise.all((await one.threads("North")).map(async ({ threadId }) => (await messages(threadId)).filter(({ card }) => card?.questionRequest || card?.requestId).map((message) => ({ ...message, threadId }))))).flat();
    const [card] = await until(async () => { const found = await cards(); expect(found.length).toBeGreaterThan(0); return found; });
    expect(one.inside().map(({ signal }: any) => signal)).toEqual(["bot", "failed"]);
    await quiet();
    expect(await cards()).toHaveLength(1);
    const told = ((await ok("GET", "/api/notifications")).notifications as { kind: string; threadId: string }[]).filter(({ threadId }) => threadId === card.threadId);
    expect(told, JSON.stringify(told)).toHaveLength(1);
    // Its time is up while the server is stopped.
    await server.restart(() => { expect(file((db) => db.prepare("UPDATE questions SET due_at = 1 WHERE thread = ?").run(card.threadId).changes)).toBe(1); });
    owner = server.ownerCookie();
    await until(async () => { expect((await one.threads("North")).find(({ threadId }) => threadId === card.threadId)!.closedBy).toBeTruthy(); });
    expect((await cards())[0].card).toMatchObject({ expired: true });
    expect(one.inside().at(-1)).toMatchObject({ signal: "unanswered", effect: "state" });
  } finally { rmSync(at("plays.json"), { force: true }); }
}, 180_000);

it("leaves the bot it was passed to once the rules point to a third one, and not when they point to the old one", async () => {
  const one = await channel("Third");
  await one.post("mango-3");
  await one.talk("South");
  await one.post("mango-3", { status: "doing" });
  await one.talk("South", 2);
  // The third bot only reads it: the same order would have it passed on again.
  writeFileSync(at("calls.json"), JSON.stringify({ ...CALLS, mango: [] }));
  try {
    await one.post("mango-3", { region: "east", status: "new" });
    expect((await asked(await one.talk("Counter")))[0]).toContain('order: "mango-3"');
    expect(one.outside()).toBe("east-team");
    await one.post("mango-3", { region: "east", status: "doing" });
    await one.talk("Counter", 2);
  } finally { writeFileSync(at("calls.json"), JSON.stringify(CALLS)); }
}, 180_000);

it("stays with the bot a failure took it to", async () => {
  const one = await channel("Kept");
  writeFileSync(at("plays.json"), JSON.stringify({ [FAILING]: "refused" }));
  try {
    await one.post("mango-4");
    await until(() => { expect(one.inside().at(-1)).toMatchObject({ signal: "failed", effect: "wake", slot: "backup" }); });
    expect(one.outside()).toBe("north-team");
    await one.post("mango-4", { status: "doing" });
    await until(() => { expect(one.outside()).toBe("backup"); });
  } finally { rmSync(at("plays.json"), { force: true }); }
}, 180_000);

it("stops at the limit when two bots pass it to each other", async () => {
  const one = await channel("Loop");
  await one.post("mango-loop");
  const held = { signal: "bot", effect: "held", why: "inside", slot: "south-team" };
  await until(() => { expect(one.inside().at(-1)).toEqual(held); });
  await quiet();
  // Ten passes, and the eleventh, which waits.
  expect(one.inside().map(({ effect }: any) => effect)).toEqual([...Array<string>(11).fill("wake"), "held"]);
  const turns = async (bot: string) => (await Promise.all((await one.threads(bot)).map(({ threadId }) => asked(threadId)))).flat().length;
  expect(await turns("North") + await turns("South")).toBe(11);
  expect((await ok("GET", "/api/inbox")).rows.filter((row: any) => JSON.stringify(row).includes("Loop"))).toHaveLength(1);
}, 180_000);

it("takes an event only from the channel's own turn, also when a colleague's answer brings it back", async () => {
  const one = await channel("Asked");
  await one.post("mango-ask");
  const north = await one.talk("North");
  const say = (text: string) => ok("POST", `/api/bots/${bots.North}/messages`, { threadId: north, text });
  const heard = (words: string) => until(async () => { expect(JSON.stringify(await messages(north))).toContain(words); expect((await one.threads("North"))[0]!.busy ?? false).toBe(false); });
  await say("pass-it-for-me");
  await heard("pass-it-for-me");
  await say("ask-about-chairs");
  await heard("chairs-are-four");
  await quiet();
  expect(one.inside()).toEqual([]);
  expect(await one.threads("South")).toEqual([]);
  writeFileSync(at("release"), "");
  expect((await asked(await one.talk("South")))[0]).toContain('note: "needs-a-part"');
  expect(one.inside()).toEqual([expect.objectContaining({ signal: "bot", effect: "wake", slot: "south-team" })]);
}, 180_000);

it("returns an event once a person answers the card its finished turn left, and not when they only write", async () => {
  const one = await channel("Carded"), card = async (threadId: string) => (await messages(threadId)).find((message) => message.card?.requestId)?.card;
  await one.post("mango-card");
  const north = await one.talk("North"), asks = await until(async () => { const found = await card(north); expect(found).toBeTruthy(); return found; });
  await ok("POST", `/api/threads/${north}/respond`, { requestId: asks.requestId, behavior: "answer", message: "to-the-south" });
  expect((await asked(await one.talk("South")))[0]).toContain('note: "from-the-card"');
  expect(one.inside()).toEqual([expect.objectContaining({ signal: "bot", effect: "wake", slot: "south-team" })]);
  const other = await channel("Written");
  await other.post("mango-card-2");
  const written = await other.talk("North");
  await until(async () => { expect(await card(written)).toBeTruthy(); });
  await ok("POST", `/api/bots/${bots.North}/messages`, { threadId: written, text: "to-the-south" });
  await other.talk("North", 2);
  await quiet();
  expect(other.inside()).toEqual([]);
}, 180_000);

it("shows what it ignored by its shape alone, and forgets it when asked", async () => {
  const one = await channel("Ignored"), shown = async () => ok("GET", `/api/event-channels/${one.id}/ignored`);
  await one.post("papaya-1", { assigneeId: { id: "papaya-2" } });
  const page = await until(async () => { const found = await shown(); expect(found.groups).toHaveLength(1); return found; });
  expect(JSON.stringify(page)).not.toContain("papaya");
  expect(await one.threads("North")).toEqual([]);
  await ok("DELETE", `/api/event-channels/${one.id}/ignored`, { confirmed: true });
  expect((await shown()).groups).toEqual([]);
}, 60_000);

// Last, with the one after it: it turns the single line on, which every turn from here on follows.
it("with the single line on, takes the event and the question of a session beside the subject's own, which works", async () => {
  rmSync(at("release"), { force: true });
  await server.restart((dir) => { const config = join(dir, "config.json"), saved = JSON.parse(readFileSync(config, "utf8")); writeFileSync(config, JSON.stringify({ ...saved, features: { ...saved.features, singleLine: true } })); });
  owner = server.ownerCookie();
  const one = await channel("Aside"), busy = async () => (await one.threads("North")).filter(({ busy: works }) => works).map(({ threadId }) => threadId);
  const aside = (known: readonly string[]) => until(async () => { const found = (await one.threads("North")).find(({ threadId }) => !known.includes(threadId)); expect(found).toBeTruthy(); return found!.threadId; });
  const closed = (threadId: string) => until(async () => { expect((await one.threads("North")).find((each) => each.threadId === threadId)!.closedBy).toBeTruthy(); });
  await one.post("crates-held");
  const [main] = await until(async () => { const found = await busy(); expect(found).toHaveLength(1); return found; });
  await one.post("crates-held", {}, "unsure-of-crates");
  const asking = await aside([main!]);
  const card = await until(async () => { const found = (await messages(asking)).find((message) => message.card?.requestId)?.card; expect(found).toBeTruthy(); return found; });
  await quiet();
  expect((await one.threads("North")).find(({ threadId }) => threadId === asking)!.closedBy, "its question keeps it open").toBeFalsy();
  await ok("POST", `/api/threads/${asking}/respond`, { requestId: card.requestId, behavior: "answer", message: "the-street-is-long" });
  // The answer opens the chat again for whoever gave it, but the session of the line is over.
  await until(() => { expect(file((db) => db.prepare("SELECT ended FROM conversations WHERE thread = ?").get(asking))).toMatchObject({ ended: expect.any(Number) }); });
  await one.post("crates-held", {}, "pass-the-crates");
  const passing = await aside([main!, asking]);
  await until(() => { expect(one.inside()).toEqual([expect.objectContaining({ signal: "bot", effect: "wake", slot: "south-team" })]); });
  await closed(passing);
  expect(await busy()).toEqual([main]);
  expect(await one.threads("South"), "the subject has one bot at a time").toEqual([]);
  writeFileSync(at("release"), "");
  try { expect((await asked(await one.talk("South")))[0]).toContain('note: "from-a-person"'); } finally { rmSync(at("release"), { force: true }); }
}, 180_000);

it("with the single line on, a session beside guides the one that works only where the channel may write by itself", async () => {
  rmSync(at("release"), { force: true });
  const one = await channel("Guided"), mandate = `/api/automations/${one.id}/mandate`;
  const found = (known: readonly string[]) => until(async () => { const next = (await one.threads("North")).find(({ threadId }) => !known.includes(threadId)); expect(next).toBeTruthy(); return next!.threadId; });
  const closed = (threadId: string) => until(async () => { expect((await one.threads("North")).find((each) => each.threadId === threadId)!.closedBy).toBeTruthy(); });
  await one.post("crates-held");
  const main = await found([]);
  await until(async () => { expect((await one.threads("North"))[0]!.busy).toBe(true); });
  const db = new DatabaseSync(join(dirname(server.dumpPath), WORK_LINES_DB_FILE), { readOnly: true }), { line } = db.prepare("SELECT line FROM sessions WHERE thread = ?").get(main) as { line: string };
  db.close();
  try {
    writeFileSync(at("calls.json"), JSON.stringify({ "tell-the-other": [{ server: "agents", name: "line_act", input: { action: "guide", line: line.slice(0, 8), text: "count-the-chairs" } }], ...CALLS }));
    await one.post("crates-held", {}, "tell-the-other");
    const without = await found([main]);
    await closed(without);
    expect((await asked(without))[0]).not.toContain("line_act");
    // The rule holds whatever the words say.
    expect((await messages(without)).find(({ tool }) => tool?.name === "line_act")?.tool).toMatchObject({ ok: false });
    await ok("PUT", mandate, { classes: ["write"], native: "refused", outside: "refuse" });
    await one.post("crates-held", {}, "tell-the-other");
    const given = await found([main, without]);
    await closed(given);
    expect((await asked(given))[0]).toContain(`line_act with action guide and line ${line.slice(0, 8)}`);
    expect((await messages(given)).find(({ tool }) => tool?.name === "line_act")?.tool).toMatchObject({ ok: true });
    writeFileSync(at("release"), "");
    // Once, from the call that was let through.
    await until(async () => { expect((await asked(main)).filter((text) => text.includes("count-the-chairs"))).toHaveLength(1); });
  } finally { writeFileSync(at("release"), ""); writeFileSync(at("calls.json"), JSON.stringify(CALLS)); }
}, 180_000);
