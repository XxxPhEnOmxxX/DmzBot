import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { releaseMcpServers } from "./testing/mcp-release.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));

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
  /** Cards of the calls refused until the yes, in every conversation of the bot. */
  const held = async () => {
    const threads = ((await api("/api/bots", undefined, "GET")).bots as Array<any>).find((one) => one.id === bot.id).tasks as Array<{ threadId: string }>;
    const rows = await Promise.all(threads.map(async (thread) => (await api(`/api/threads/${thread.threadId}/messages`, undefined, "GET")).messages as Array<any>));
    return rows.flat().filter((message) => message.card?.heldAction);
  };
  return { session, api, run, send, outside, cards, allowAll, replies, memory, held, planPath, botId: bot.id as string };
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
    // The yes is in the decision log, without what the card showed (2026-12-13-13).
    const rows = () => readdirSync(join(f.session.info.dataDir, "decisions")).flatMap((name) => readFileSync(join(f.session.info.dataDir, "decisions", name), "utf8").trim().split("\n"))
      .map((line) => JSON.parse(line) as { tool?: string; decision: string; summary?: string }).filter((row) => row.tool === "memory_log");
    await expect.poll(rows).toEqual([expect.objectContaining({ decision: "user-approved" })]);
    expect(rows()[0]!.summary).toBeUndefined();
  } finally { await f.session.close(); }
}, 90_000);

// Publishing follows the bot's "Send on your behalf" rule (spec 2026-12-13-13, item 7), at Full access too.
// publish_app is mounted only with app hosting, so it is covered in host/held-actions.test.ts.
const PUBLICATIONS = [{ tool: "share", arguments: { action: "publish" } }, { tool: "share", arguments: { action: "publish_to_repo", repo: "acme/templates" } }];

it("asks before publishing under an ask-before-sending rule, and lets each call through once after the yes", async () => {
  const f = await setup();
  try {
    await f.api(`/api/bots/${f.botId}`, { outbound: { policy: "ask" } }, "PATCH");
    // One plan: the fixture counts the bot's turns. Each call runs twice, refused and then past the card.
    writeFileSync(f.planPath, JSON.stringify({ [f.botId]: { turns: PUBLICATIONS.flatMap((publication) => ["Waiting", `Passed ${publication.arguments.action}`]
      .map((reply) => ({ steps: [{ ...publication, expectError: true }], reply }))) } }));
    for (const publication of PUBLICATIONS) {
      const before = (await f.held()).length;
      await f.send("Publish it", "needs-user");
      expect((await f.held()).slice(before).map((message) => message.card.heldCode), publication.arguments.action).toEqual(["approval.held.outbound"]);
      await f.allowAll();
      await expect.poll(async () => (await f.replies()).includes(`Passed ${publication.arguments.action}`), { timeout: 30_000 }).toBe(true);
      // The yes reached the route, which refuses on its own here (nothing to publish): no second card.
      expect(await f.held(), publication.arguments.action).toHaveLength(before + 1);
    }
  } finally { await f.session.close(); }
}, 90_000);

it("posts no such card in a routine, where nobody is watching", async () => {
  const f = await setup();
  try {
    await f.api(`/api/bots/${f.botId}`, { outbound: { policy: "ask" } }, "PATCH");
    writeFileSync(f.planPath, JSON.stringify({ [f.botId]: { steps: PUBLICATIONS.map((step) => ({ ...step, expectError: true })), reply: "Ran" } }));
    const made = await f.api("/api/routines", { name: "Publish", botId: f.botId, prompt: "Publish the site.", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true });
    await f.api(`/api/routines/${made.routine.id}/run`, {});
    await expect.poll(async () => ((await f.api("/api/routines", undefined, "GET")).runs as Array<{ status: string }>).map((run) => run.status), { timeout: 30_000 }).toEqual(["completed"]);
    expect(await f.held()).toEqual([]);
  } finally { await f.session.close(); }
}, 90_000);

// Spec item 5: a rule that sends without asking also holds after outside content. The calls name nobody and no room, so the
// routes refuse them on their own; what is under test is the card in front of them.
it("lets a message go without a card after outside content only under a rule that sends without asking", async () => {
  const f = await setup();
  try {
    const sends = [{ tool: "message_person", arguments: { to: "Nobody", message: "Numbers are in" }, expectError: true },
      { tool: "post_to_room", arguments: { group_id: "no-such-room", message: "Numbers are in" }, expectError: true }];
    writeFileSync(f.planPath, JSON.stringify({ [f.botId]: { turns: [{ steps: [READ_DATA, ...sends], reply: "Sent" }, { steps: [READ_DATA, ...sends], reply: "Waiting" }] } }));
    await f.api(`/api/bots/${f.botId}`, { outbound: { policy: "allow" } }, "PATCH");
    await f.send("Read the sheet and tell them");
    expect(await f.held()).toEqual([]);
    await f.api(`/api/bots/${f.botId}`, { outbound: { policy: "ask" } }, "PATCH");
    await f.send("Tell them again", "needs-user");
    expect((await f.held()).map((message) => message.card.tool)).toEqual(["message_person", "post_to_room"]);
  } finally { await f.session.close(); }
}, 90_000);

// Classifying a server of the person's own (spec 2026-12-13-13, item 8).
it("raises a tool's class at once, lowers it only after the yes, and never in a routine", async () => {
  const f = await setup();
  try {
    releaseMcpServers(f.session.info.dataDir, ["notes"]);
    await f.api("/api/mcp/servers", { name: "notes", command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", FAKE_MCP] });
    await f.api("/api/mcp/servers/notes", { enabled: true }, "PATCH");
    const saved = () => (JSON.parse(readFileSync(join(f.session.info.dataDir, "config.json"), "utf8")).mcpServers.notes.toolClasses);
    const classify = (cls: string, expectError = false) => ({ tool: "mcp_server", arguments: { action: "classify", name: "notes", tool: "read_notes", class: cls }, ...(expectError ? { expectError } : {}) });
    writeFileSync(f.planPath, JSON.stringify({ [f.botId]: { turns: [
      { steps: [{ tool: "mcp_server", arguments: { action: "tools", name: "notes" } }, classify("delete"), classify("write")], reply: "Asked" },
      { steps: [], reply: "Done" },
      { steps: [classify("read", true)], reply: "Ran" },
    ] } }));
    await f.send("Check how the notes tools count", "needs-user");
    expect(saved(), "raised at once, and not yet lowered").toEqual({ read_notes: "delete" });
    await f.allowAll();
    await expect.poll(async () => (await f.replies()).includes("Done"), { timeout: 30_000 }).toBe(true);
    expect(saved()).toEqual({ read_notes: "write" });

    const made = await f.api("/api/routines", { name: "Classify", botId: f.botId, prompt: "Lower the notes tool.", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true });
    await f.api(`/api/routines/${made.routine.id}/run`, {});
    await expect.poll(async () => ((await f.api("/api/routines", undefined, "GET")).runs as Array<{ status: string }>).map((run) => run.status), { timeout: 30_000 }).toEqual(["completed"]);
    expect(saved()).toEqual({ read_notes: "write" });
  } finally { await f.session.close(); }
}, 120_000);
