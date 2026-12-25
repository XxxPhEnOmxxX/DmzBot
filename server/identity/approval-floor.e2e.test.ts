// A person without bots.trust on the real server (ADR 0012, item 1.6): a bot on Full access asks before acting for them,
// they answer their own card, and what the bot remembers doesn't answer for them. An Admin and an automation are left as
// they were.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { EVERYDAY_PERMISSIONS } from "../../shared/identity/permissions.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; approvalMode?: string; defaultBot?: { person?: string } };
type Card = { requestId?: string; answered?: string; heldCode?: string; allowKey?: string; commandAllowlist?: unknown };
type Line = { card?: Card };

let server: IdentityServer;
let owner: string, member: string;
let shared: Bot, own: Bot;

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  member = server.cookieFor(EVERYDAY_PERMISSIONS.filter((one) => one !== "webhooks.create" && one !== "publish.create"));
  const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Vera", visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  shared = made.body.bot as Bot;
  expect((await server.answer("PUT", `/api/bots/${shared.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  own = ((await server.answer("GET", "/api/bots", member)).body.bots as Bot[]).find((bot) => bot.defaultBot)!;
}, 180_000);
afterAll(async () => { await server?.stop(); });

const lines = async (who: string, threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages`, who)).body.messages as Line[];
const open = async (who: string, threadId: string) => (await lines(who, threadId)).find((line) => line.card?.requestId && !line.card.answered)?.card;

/** Opens a turn with `start`, then has its engine ask to run a command. `behavior` settles when the engine is answered. */
async function ask(start: () => Promise<{ status: number; body: unknown }>) {
  rmSync(server.dumpPath, { force: true });
  const started = await start();
  expect(started.status, JSON.stringify(started.body)).toBeLessThan(300);
  let socketPath: string | undefined;
  await expect.poll(() => {
    try { socketPath = existsSync(server.dumpPath) ? (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { askSocket?: string }).askSocket : undefined; } catch { socketPath = undefined; }
    return Boolean(socketPath);
  }, { timeout: 30_000, message: server.output().slice(-2000) }).toBe(true);
  const answer: { behavior?: string } = {};
  const socket = connect(socketPath!, () => socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), tool: "Bash", input: { command: "echo hi" } })}\n`));
  socket.on("error", () => {});
  socket.on("data", (chunk) => { answer.behavior = (JSON.parse(String(chunk).split("\n")[0]!) as { behavior?: string }).behavior; socket.end(); });
  return answer;
}
const card = async (who: string, threadId: string) => {
  let found: Card | undefined;
  await expect.poll(async () => Boolean(found = await open(who, threadId)), { timeout: 30_000, message: server.output().slice(-2000) }).toBe(true);
  return found!;
};
const respond = (who: string, threadId: string, requestId: string, more: Record<string, unknown> = {}) =>
  server.answer("POST", `/api/threads/${threadId}/respond`, who, {}, { requestId, behavior: "allow", ...more });
const send = (who: string, bot: Bot, threadId: string) => () => server.answer("POST", `/api/bots/${bot.id}/messages`, who, {}, { threadId, text: "run it", sendId: randomUUID() });
const newThread = async (who: string, bot: Bot) => ((await server.answer("POST", `/api/bots/${bot.id}/tasks`, who, {}, {})).body.task as { threadId: string }).threadId;
const room = async (name: string) => {
  const made = await server.answer("POST", "/api/groups", owner, {}, { name, memberIds: [shared.id] });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.group as { id: string; threadId: string };
};
const post = (who: string, at: { id: string; threadId: string }) => () => server.answer("POST", `/api/groups/${at.id}/messages`, who, {}, { text: "@Vera run it", threadId: at.threadId, sendId: randomUUID() });

describe("a person without bots.trust", () => {
  it("is asked by their own bot on Full access, and answers the card themselves", async () => {
    expect(own.approvalMode).toBe("full");
    const answer = await ask(send(member, own, own.threadId));
    const asked = await card(member, own.threadId);
    expect(asked.heldCode).toBe("approval.held.permission");
    expect([asked.allowKey, asked.commandAllowlist]).toEqual([undefined, undefined]);
    expect(answer.behavior).toBeUndefined();
    const answered = await respond(member, own.threadId, asked.requestId!);
    expect(answered.status, JSON.stringify(answered.body)).toBe(200);
    await expect.poll(() => answer.behavior, { timeout: 30_000 }).toBe("allow");
  }, 120_000);

  it("is asked in a room, though the bot there is on Full access", async () => {
    const hall = await room("Held");
    const answer = await ask(post(member, hall));
    const asked = await card(member, hall.threadId);
    expect(answer.behavior).toBeUndefined();
    expect((await respond(member, hall.threadId, asked.requestId!)).status).toBe(200);
    await expect.poll(() => answer.behavior, { timeout: 30_000 }).toBe("allow");
  }, 120_000);

  it("is not answered for by a command the bot remembers", async () => {
    const theirs = await newThread(owner, shared);
    expect((await server.answer("PATCH", `/api/bots/${shared.id}/tasks/${theirs}`, owner, {}, { approvalMode: "ask" })).status).toBe(200);
    await ask(send(owner, shared, theirs));
    const remember = await card(owner, theirs);
    expect(remember.commandAllowlist, "the command can be remembered").toBeDefined();
    expect((await respond(owner, theirs, remember.requestId!, { rememberCommand: true })).status).toBe(200);

    const mine = await newThread(member, shared);
    const answer = await ask(send(member, shared, mine));
    await card(member, mine);
    expect(answer.behavior).toBeUndefined();
  }, 180_000);
});

describe("everyone else", () => {
  it("leaves an Admin's turn on Full access as it was: no card", async () => {
    const theirs = await newThread(owner, shared);
    const answer = await ask(send(owner, shared, theirs));
    await expect.poll(() => answer.behavior, { timeout: 30_000, message: server.output().slice(-2000) }).toBe("allow");
    expect(await open(owner, theirs)).toBeUndefined();
  }, 120_000);

  it("refuses the command of that person's own routine without a card: freeing it takes bots.trust", async () => {
    const made = await server.answer("POST", "/api/routines", member, {}, { name: "Echo", prompt: "run it", botId: own.id, enabled: true, schedule: { type: "once", at: Date.now() + 86_400_000 } });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const id = (made.body.routine as { id: string }).id;
    const run = () => ask(() => server.answer("POST", `/api/routines/${id}/run`, member));
    const refused = await run();
    await expect.poll(() => refused.behavior, { timeout: 30_000, message: server.output().slice(-2000) }).toBe("deny");
    // Freeing commands takes bots.trust, so this person cannot give it to their own routine.
    const given = await server.answer("PUT", `/api/automations/${id}/mandate`, member, {}, { classes: [], native: "free", outside: "refuse" });
    expect(given.status, JSON.stringify(given.body)).toBe(403);
    expect(await open(member, own.threadId)).toBeUndefined();
  }, 120_000);
});
