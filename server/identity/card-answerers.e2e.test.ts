// Who may answer, or undo, a card that several people read, on a server (ADR 0011): whoever sent the request or started
// the conversation, and the bot's owner. No other member, and not whoever merely manages bots.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { connect } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Room = { id: string; threadId: string };
type Line = { id: string; role: string; kind?: string; automation?: { executionThreadId: string }; card?: { requestId?: string; answered?: string; answeredBy?: unknown } };
const REFUSAL = /can answer this card\.$/u;
let server: IdentityServer;
let owner: string, ana: string, bia: string, manager: string, writer: string;
let botId: string;

type Launch = { askSocket: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
/** What the engine of the turn `start` opens was launched with. */
async function launchedBy(start: () => Promise<{ status: number; body: unknown }>): Promise<Launch> {
  rmSync(server.dumpPath, { force: true });
  const started = await start();
  expect(started.status, JSON.stringify(started.body)).toBeLessThan(300);
  let launched: Launch | undefined;
  await expect.poll(() => {
    try { launched = existsSync(server.dumpPath) ? JSON.parse(readFileSync(server.dumpPath, "utf8")) as Launch : undefined; } catch { launched = undefined; }
    return Boolean(launched?.askSocket);
  }, { timeout: 30_000 }).toBe(true);
  return launched!;
}
const room = async (name: string) => {
  const made = await server.answer("POST", "/api/groups", owner, {}, { name, memberIds: [botId] });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.group as Room;
};
const post = (who: string, at: Room, text: string) => server.answer("POST", `/api/groups/${at.id}/messages`, who, {}, { text, threadId: at.threadId, sendId: randomUUID() });
const lines = async (threadId: string, who = owner) => (await server.answer("GET", `/api/threads/${threadId}/messages`, who)).body.messages as Line[];
/** Has the running turn ask permission for a command, and answers the card that shows in `threadId`. */
async function cardFrom(launched: Launch, threadId: string, reader = owner): Promise<Line> {
  const socket = connect(launched.askSocket, () => socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), tool: "Bash", input: { command: "echo hi" } })}\n`));
  socket.on("error", () => {});
  let card: Line | undefined;
  await expect.poll(async () => Boolean(card = (await lines(threadId, reader)).find((line) => line.card?.requestId && !line.card.answered)), { timeout: 30_000 }).toBe(true);
  return card!;
}
const respond = (who: string, threadId: string, requestId: string, behavior: "allow" | "deny" = "allow") =>
  server.answer("POST", `/api/threads/${threadId}/respond`, who, {}, { requestId, behavior });

async function refused(who: string, threadId: string, requestId: string) {
  for (const behavior of ["allow", "deny"] as const) {
    const answer = await respond(who, threadId, requestId, behavior);
    expect([answer.status, String(answer.body.error)]).toEqual([403, expect.stringMatching(REFUSAL)]);
  }
  const byBot = await server.answer("POST", `/api/bots/${botId}/respond`, who, {}, { requestId, behavior: "allow", threadId });
  expect(byBot.status, JSON.stringify(byBot.body)).toBeGreaterThanOrEqual(400);
  expect((await lines(threadId)).find((line) => line.card?.requestId === requestId)?.card?.answered, "the card is still open").toBeFalsy();
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  ana = server.cookieFor([]);
  bia = server.cookieFor([]);
  manager = server.cookieFor(["bots.manage"]);
  writer = server.cookieFor(["routines.create"]);
  const made = await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Vera", visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "teamwork", "setup", "files"));
  botId = (made.body.bot as { id: string }).id;
  expect((await server.answer("PATCH", `/api/bots/${botId}`, owner, {}, { approvalMode: "ask" })).status).toBe(200);
  expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("a card several people read", () => {
  it("is answered by whoever sent the request, and by no other member or manager of bots", async () => {
    const hall = await room("Sent");
    const card = await cardFrom(await launchedBy(() => post(ana, hall, "run it")), hall.threadId);
    for (const other of [bia, manager]) await refused(other, hall.threadId, card.card!.requestId!);
    const answered = await respond(ana, hall.threadId, card.card!.requestId!);
    expect(answered.status, JSON.stringify(answered.body)).toBe(200);
    expect(answered.body.outcome).not.toBe("unavailable");
  }, 90_000);

  it("is also the bot's owner's to answer", async () => {
    const hall = await room("Owned");
    const card = await cardFrom(await launchedBy(() => post(bia, hall, "run it")), hall.threadId);
    await refused(ana, hall.threadId, card.card!.requestId!);
    expect((await respond(owner, hall.threadId, card.card!.requestId!, "deny")).status).toBe(200);
  }, 90_000);

  it("has a receipt that only who may answer it undoes", async () => {
    const hall = await room("Undone");
    const launched = await launchedBy(() => post(manager, hall, "call yourself Scout"));
    const proposed = await server.answer("POST", "/api/internal/profile-requests", undefined, { authorization: `Bearer ${launched.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN}` },
      { fromBotId: botId, fromThreadId: hall.threadId, changes: { title: "Scout" }, reason: "asked" });
    expect(proposed.body.state, JSON.stringify(proposed.body)).toBe("applied");
    const undo = (who: string) => server.answer("POST", `/api/threads/${hall.threadId}/undo`, who, {}, { requestId: proposed.body.requestId });
    for (const other of [ana, bia]) {
      const kept = await undo(other);
      expect([kept.status, String(kept.body.error)]).toEqual([403, expect.stringMatching(REFUSAL)]);
    }
    expect((await undo(manager)).body).toMatchObject({ ok: true, undone: true });
  }, 90_000);

  it("in the copy a routine's run leaves in its author's chat, is the author's alone to answer", async () => {
    // Its own bot: the turns the tests above leave running hold the other one.
    const made = await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Rita", visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "teamwork", "setup", "files"));
    const botId = (made.body.bot as { id: string }).id;
    expect((await server.answer("PATCH", `/api/bots/${botId}`, owner, {}, { approvalMode: "ask" })).status).toBe(200);
    expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    const chats = async () => ((await server.answer("GET", "/api/bots", writer)).body.bots as { id: string; tasks: { threadId: string }[] }[]).find((bot) => bot.id === botId)!.tasks.map((one) => one.threadId);
    // A member's routine runs and reports in that member's own chats, never in the bot owner's (2026-12-17-39).
    const routine = await server.answer("POST", "/api/routines", writer, {}, {
      name: "Inbox watch", prompt: "run it", botId, enabled: false,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    expect(routine.status, JSON.stringify(routine.body)).toBe(201);
    const launched = await launchedBy(() => server.answer("POST", `/api/routines/${(routine.body.routine as { id: string }).id}/run`, writer));
    const socket = connect(launched.askSocket, () => socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), kind: "question", tool: "ask_user", input: { question: "Which inbox?" } })}\n`));
    socket.on("error", () => {});
    let at = "", copy: Line | undefined;
    await expect.poll(async () => {
      for (const threadId of await chats()) {
        copy = (await lines(threadId, writer)).find((line) => line.automation && line.card?.requestId);
        if (copy) return (at = threadId);
      }
      return "";
    }, { timeout: 30_000 }).not.toBe("");
    for (const other of [owner, bia, manager]) {
      for (const threadId of [at, copy!.automation!.executionThreadId]) {
        const answer = await respond(other, threadId, copy!.card!.requestId!);
        expect([answer.status, answer.body.error]).toEqual([404, "no such conversation"]);
      }
    }
    const mine = await server.answer("POST", `/api/threads/${at}/respond`, writer, {}, { requestId: copy!.card!.requestId!, behavior: "answer", message: "Work" });
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
  }, 90_000);

  /** A bot of its own: the turns the tests above leave running hold the shared one. */
  const freshBot = async (name: string, by = owner) => {
    const made = await server.answer("POST", "/api/bots", by, {}, withOnly({ name, visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "teamwork", "setup", "files"));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = (made.body.bot as { id: string }).id;
    expect((await server.answer("PATCH", `/api/bots/${id}`, by, {}, { approvalMode: "ask" })).status).toBe(200);
    expect((await server.answer("PUT", `/api/bots/${id}/access`, by, {}, { everyone: "chat", people: {} })).status).toBe(200);
    return id;
  };
  const roomOf = async (name: string, who: string, memberIds: string[]) => {
    const made = await server.answer("POST", "/api/groups", who, {}, { name, memberIds });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    return made.body.group as Room;
  };

  it("is a member's own chat, which no one else can send into or answer in", async () => {
    const bot = await freshBot("Starter");
    const task = await server.answer("POST", `/api/bots/${bot}/tasks`, ana, {}, { title: "Ana's thread" });
    expect(task.status, JSON.stringify(task.body)).toBe(201);
    const threadId = (task.body.task as { threadId: string }).threadId;
    // Nobody else reads it, so no other member can send the request: the starter is the sender.
    const intruder = await server.answer("POST", `/api/bots/${bot}/messages`, owner, {}, { text: "run it", threadId });
    expect([intruder.status, intruder.body.error]).toEqual([404, "no such conversation"]);
    const sent = await launchedBy(() => server.answer("POST", `/api/bots/${bot}/messages`, ana, {}, { text: "run it", threadId }));
    const card = (await cardFrom(sent, threadId, ana)).card!.requestId!;
    for (const other of [owner, bia, manager]) expect((await respond(other, threadId, card)).status).toBe(404);
    expect((await respond(ana, threadId, card)).status).toBe(200);
  }, 90_000);

  it("is answered by who started a room's conversation, though another member sent the request", async () => {
    const bot = await freshBot("Roomer");
    const rita = server.cookieFor(["rooms.create"]);
    const hall = await roomOf("Rita's room", rita, [bot]);
    const task = await server.answer("POST", `/api/groups/${hall.id}/tasks`, rita, {}, { title: "Rita's room thread" });
    expect(task.status, JSON.stringify(task.body)).toBe(201);
    const at = { id: hall.id, threadId: (task.body.task as { threadId: string }).threadId };
    const sent = await launchedBy(() => post(owner, at, "run it"));
    const card = (await cardFrom(sent, at.threadId)).card!.requestId!;
    await refused(bia, at.threadId, card);
    const answered = await respond(rita, at.threadId, card);
    expect(answered.status, JSON.stringify(answered.body)).toBe(200);
  }, 90_000);

  it("follows a conversation a bot opened for a member back to that member alone", async () => {
    const opener = await freshBot("Opener"), helper = await freshBot("Helper");
    const task = await server.answer("POST", `/api/bots/${opener}/tasks`, ana, {}, { title: "Ana's thread" });
    const at = (task.body.task as { threadId: string }).threadId;
    const first = await launchedBy(() => server.answer("POST", `/api/bots/${opener}/messages`, ana, {}, { text: "hand it over", threadId: at }));
    // The opener, mid-way through Ana's request, hands work to a teammate in a fresh thread (coordinate_bots, thread "new").
    let helperThread = "";
    const second = await launchedBy(async () => {
      const opened = await server.answer("POST", "/api/internal/threads", undefined, { authorization: `Bearer ${first.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN}` },
        { toBotId: helper, title: "Helper job", message: "run it" });
      helperThread = String((opened.body.receipts as { threadId: string }[] | undefined)?.[0]?.threadId ?? "");
      return opened;
    });
    expect(helperThread).not.toBe("");
    const card = (await cardFrom(second, helperThread, ana)).card!.requestId!;
    // It is Ana's private chat: no one else reads it.
    for (const other of [owner, bia, manager]) expect((await respond(other, helperThread, card)).status).toBe(404);
    expect((await respond(ana, helperThread, card)).status).toBe(200);
  }, 90_000);

  /** Ana asks in a room; its bot hands two jobs to teammates, which run in threads beside the room (lanes); a card opens in one. */
  const laneCard = async (name: string) => {
    const [lead, one, two] = [await freshBot(`${name} lead`), await freshBot(`${name} one`), await freshBot(`${name} two`)];
    const hall = await roomOf(name, owner, [lead, one, two]);
    const first = await launchedBy(() => post(ana, hall, `@${name} lead split the work`));
    let receipts: { threadId?: string }[] = [];
    const second = await launchedBy(async () => {
      const handed = await server.answer("POST", "/api/internal/coordinate-bots", undefined, { authorization: `Bearer ${first.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN}` },
        { botIds: [one, two], message: "cut your part" });
      receipts = (handed.body.receipts as { threadId?: string }[] | undefined) ?? [];
      return handed;
    });
    const lanes = receipts.map((receipt) => String(receipt.threadId ?? "")).filter(Boolean);
    expect(lanes.length, JSON.stringify(receipts)).toBe(2);
    let at = "", card = "";
    const socket = connect(second.askSocket, () => socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), tool: "Bash", input: { command: "echo hi" } })}\n`));
    socket.on("error", () => {});
    await expect.poll(async () => {
      for (const threadId of lanes) {
        const open = (await lines(threadId, ana)).find((line) => line.card?.requestId && !line.card.answered);
        if (open) { at = threadId; card = open.card!.requestId!; return true; }
      }
      return false;
    }, { timeout: 30_000 }).toBe(true);
    return { at, card, hall };
  };

  it("follows a job a bot opened beside a room back to who asked in the room, and to no other member", async () => {
    const { at, card } = await laneCard("Lanes");
    await refused(bia, at, card);
    const answered = await respond(ana, at, card);
    expect(answered.status, JSON.stringify(answered.body)).toBe(200);
  }, 90_000);

  it("leaves the job's thread read by the whole room, whoever asked", async () => {
    const { at } = await laneCard("Seen");
    for (const who of [ana, bia, owner]) expect((await server.answer("GET", `/api/threads/${at}/messages`, who)).status).toBe(200);
    expect(JSON.stringify((await server.answer("GET", "/api/bots?messages=0", bia)).body)).not.toContain("laneAskedBy");
  }, 90_000);

  it("is answered by whoever manages bots and reads the conversation, when no active person owns the bot", async () => {
    const maker = server.cookieFor(["rooms.create"]);
    const { email } = (await server.answer("GET", "/api/identity/me", maker)).body.person as { email: string };
    const key = ((await server.answer("GET", "/api/team/people", owner)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
    const bot = await freshBot("Orphan");
    expect((await server.answer("PUT", `/api/bots/${bot}/reports-to`, owner, {}, { person: key })).status).toBe(200);
    const hall = await roomOf("Nobody's", maker, [bot]);
    const people = (await server.answer("GET", "/api/identity/people", owner)).body.people as { id: string; email: string }[];
    expect((await server.answer("PATCH", `/api/identity/people/${people.find((one) => one.email === email)!.id}`, owner, {}, { state: "disabled" })).status).toBe(200);
    const card = (await cardFrom(await launchedBy(() => post(bia, hall, "run it")), hall.threadId, bia)).card!.requestId!;
    await refused(ana, hall.threadId, card);
    const answer = await respond(manager, hall.threadId, card);
    expect([answer.status, answer.body.error]).toEqual([200, undefined]);
  }, 90_000);

  const decisions = async () => (await server.answer("GET", "/api/decisions", owner)).body.decisions as { requestId: string; decision: string; actor: unknown }[];
  const settled = async (threadId: string, requestId: string, reader = owner) => (await lines(threadId, reader)).find((line) => line.card?.requestId === requestId && line.card.answeredBy)?.card?.answeredBy;

  it("records who answered, in the decision log and on the settled card, for the sender and for the owner", async () => {
    for (const [who, behavior, verdict] of [[ana, "allow", "user-approved"], [owner, "deny", "user-denied"]] as const) {
      // A room of its own each time: a second request in one room would only queue behind the running turn.
      const hall = await roomOf(`Recorded ${verdict}`, owner, [await freshBot(`Recorder ${verdict}`)]);
      const card = (await cardFrom(await launchedBy(() => post(ana, hall, "run it")), hall.threadId)).card!.requestId!;
      expect((await respond(who, hall.threadId, card, behavior)).status).toBe(200);
      // A session's email is not written in server mode: the person's account id and name are.
      await expect.poll(async () => (await decisions()).find((row) => row.requestId === card && row.decision === verdict)?.actor)
        .toEqual({ kind: "session", sessionId: expect.any(String), label: expect.any(String), userId: expect.any(String) });
      await expect.poll(() => settled(hall.threadId, card)).toEqual({ kind: "session", name: expect.any(String), person: expect.stringMatching(/^p_/u) });
    }
  }, 120_000);

  it("never shows who started a conversation in a task, a room's task or the bot list", async () => {
    const bot = await freshBot("Hidden");
    const rita = server.cookieFor(["rooms.create"]);
    const task = await server.answer("POST", `/api/bots/${bot}/tasks`, ana, {}, { title: "Ana's thread" });
    expect(task.status, JSON.stringify(task.body)).toBe(201);
    const hall = await roomOf("Hidden room", rita, [bot]);
    const roomTask = await server.answer("POST", `/api/groups/${hall.id}/tasks`, rita, {}, { title: "Rita's thread" });
    expect(roomTask.status, JSON.stringify(roomTask.body)).toBe(201);
    for (const seen of [task.body, roomTask.body, (await server.answer("GET", "/api/bots?messages=0", ana)).body, (await server.answer("GET", "/api/bots?messages=0", owner)).body]) expect(JSON.stringify(seen)).not.toContain("startedBy");
  }, 90_000);

  it("keeps who asked for a room job after the server restarts", async () => {
    const { at, card } = await laneCard("Kept");
    await server.restart();
    // The restart ends the turn that asked, so the card is settled; who may answer it is not.
    for (const behavior of ["allow", "deny"] as const) expect((await respond(bia, at, card, behavior)).status).toBe(403);
    expect((await respond(ana, at, card)).status).not.toBe(403);
  }, 120_000);

  /** A request as a program on the server's own machine sends it: straight to the port, with no proxy and no cookie. */
  const fromThisMachine = (path: string, sent: unknown) => new Promise<number>((resolve, reject) => {
    const port = /dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/u.exec(server.output())![1]!;
    const text = JSON.stringify(sent);
    const req = request({ host: "127.0.0.1", port: Number(port), method: "POST", path, headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(text)), origin: `http://127.0.0.1:${port}` } },
      (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); });
    req.on("error", reject);
    req.end(text);
  });

  it("is answered by no request without a session, from outside or from the machine itself, and stays open", async () => {
    const botOfRoom = await freshBot("Unsigned");
    const hall = await roomOf("Unsigned", owner, [botOfRoom]);
    const card = (await cardFrom(await launchedBy(() => post(ana, hall, "run it")), hall.threadId)).card!.requestId!;
    const attempts: Array<[string, unknown]> = [
      [`/api/threads/${hall.threadId}/respond`, { requestId: card, behavior: "allow" }],
      [`/api/threads/${hall.threadId}/respond`, { requestId: card, behavior: "deny" }],
      [`/api/bots/${botOfRoom}/respond`, { requestId: card, behavior: "allow", threadId: hall.threadId }],
      [`/api/bots/${botOfRoom}/always-allow`, { allowKey: "shell:echo" }],
      [`/api/threads/${hall.threadId}/undo`, { requestId: card }],
    ];
    for (const [path, sent] of attempts) {
      expect([path, (await server.answer("POST", path, undefined, {}, sent)).status]).toEqual([path, 401]);
      expect([path, await fromThisMachine(path, sent)]).toEqual([path, 401]);
    }
    expect((await lines(hall.threadId)).find((line) => line.card?.requestId === card)?.card?.answered, "the card is still open").toBeFalsy();
    expect((await respond(ana, hall.threadId, card)).status).toBe(200);
  }, 90_000);
});
