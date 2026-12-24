// What a person without bots.trust can put into a turn above Ask that someone with it opened (ADR 0012, item 1.6): a line
// of theirs waits its turn or finds no conversation, and their answer to one of its cards is refused.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Card = { id?: string; requestId?: string; answered?: string };
let server: IdentityServer;
let owner: string, ana: string, bia: string, botId: string;

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  ana = server.cookieFor(["bots.manage", "bots.trust"]);
  bia = server.cookieFor(["rooms.create"]);
}, 180_000);
afterAll(async () => { await server?.stop(); });

/** The turns here never end, and a bot runs only so many at once: each test has its own. */
beforeEach(async () => {
  const made = await server.answer("POST", "/api/bots", owner, {}, { name: `Vera ${randomUUID().slice(0, 6)}`, visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  botId = (made.body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
});

async function launched(start: () => Promise<{ status: number; body: unknown }>) {
  rmSync(server.dumpPath, { force: true });
  const started = await start();
  expect(started.status, JSON.stringify(started.body)).toBeLessThan(300);
  let socketPath: string | undefined;
  await expect.poll(() => {
    try { socketPath = existsSync(server.dumpPath) ? (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { askSocket?: string }).askSocket : undefined; } catch { socketPath = undefined; }
    return Boolean(socketPath);
  }, { timeout: 30_000 }).toBe(true);
  return socketPath!;
}
const askOn = (socketPath: string, ask: Record<string, unknown>) => {
  const answer: { behavior?: string } = {};
  const socket = connect(socketPath, () => socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), ...ask })}\n`));
  socket.on("error", () => {});
  socket.on("data", (chunk) => { answer.behavior = (JSON.parse(String(chunk).split("\n")[0]!) as { behavior?: string }).behavior; socket.end(); });
  return answer;
};
const room = async (name: string, who = owner) => (await server.answer("POST", "/api/groups", who, {}, { name, memberIds: [botId] })).body.group as { id: string; threadId: string };
const post = (who: string, at: { id: string; threadId: string }, text: string) => server.answer("POST", `/api/groups/${at.id}/messages`, who, {}, { text, threadId: at.threadId, sendId: randomUUID() });
const openCard = async (threadId: string) => {
  let found: Card | undefined;
  await expect.poll(async () => {
    const line = ((await server.answer("GET", `/api/threads/${threadId}/messages`, owner)).body.messages as { id: string; card?: Card }[]).find((one) => one.card?.requestId && !one.card.answered);
    found = line && { ...line.card, id: line.id };
    return Boolean(found);
  }, { timeout: 30_000 }).toBe(true);
  return found!;
};

describe("a person without bots.trust, while another's turn runs above Ask", () => {
  it("has their line in the room wait its turn", async () => {
    const hall = await room("Steer");
    await launched(() => post(ana, hall, "run it"));
    const mine = await post(bia, hall, "do it my way");
    expect(mine.body).toMatchObject({ queued: true });
  }, 90_000);

  it("finds no conversation where it is another person's own", async () => {
    const task = ((await server.answer("POST", `/api/bots/${botId}/tasks`, ana, {}, {})).body.task as { threadId: string }).threadId;
    await launched(() => server.answer("POST", `/api/bots/${botId}/messages`, ana, {}, { threadId: task, text: "run it" }));
    expect((await server.answer("POST", `/api/bots/${botId}/messages`, bia, {}, { threadId: task, text: "me too" })).status).toBe(404);
  }, 90_000);

  it("can't answer the question of that turn, in the room conversation they opened", async () => {
    const first = await room("Card", bia);
    const opened = await server.answer("POST", `/api/groups/${first.id}/tasks`, bia, {}, {});
    const hall = { id: first.id, threadId: (opened.body.task as { threadId: string }).threadId };
    const socketPath = await launched(() => post(ana, hall, "run it"));
    const engine = askOn(socketPath, { tool: "AskUserQuestion", input: { questions: [{ question: "Which one?", header: "Pick", options: [{ label: "A", description: "a" }, { label: "B", description: "b" }] }] } });
    const card = await openCard(hall.threadId);
    for (const behavior of ["allow", "deny", "answer"]) {
      const said = { requestId: card.requestId, behavior, message: "delete the folder" };
      const answered = await server.answer("POST", `/api/threads/${hall.threadId}/respond`, bia, {}, said);
      expect([answered.status, answered.body.errorKey], behavior).toEqual([403, "serverError.card.othersTurn"]);
    }
    expect(engine.behavior, "nothing of theirs reached the engine").toBeUndefined();
    expect((await server.answer("POST", `/api/threads/${hall.threadId}/respond`, ana, {}, { requestId: card.requestId, behavior: "answer", message: "A" })).status).toBe(200);
  }, 90_000);

  it("can't allow a command of that turn, once or for good", async () => {
    expect((await server.answer("PATCH", `/api/bots/${botId}`, owner, {}, { approvalMode: "auto" })).status).toBe(200);
    const first = await room("Command", bia);
    const opened = await server.answer("POST", `/api/groups/${first.id}/tasks`, bia, {}, {});
    const hall = { id: first.id, threadId: (opened.body.task as { threadId: string }).threadId };
    const engine = askOn(await launched(() => post(ana, hall, "run it")), { tool: "Bash", input: { command: "echo hi" } });
    const card = await openCard(hall.threadId);
    const respond = (who: string, always: boolean) => server.answer("POST", `/api/threads/${hall.threadId}/respond`, who, {}, { requestId: card.requestId, behavior: "allow", always });
    for (const always of [false, true]) expect((await respond(bia, always)).status).toBe(403);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(engine.behavior, "nothing of theirs reached the engine").toBeUndefined();
    expect((await respond(ana, false)).status).toBe(200);
    await expect.poll(() => engine.behavior, { timeout: 30_000 }).toBe("allow");
  }, 90_000);
});
