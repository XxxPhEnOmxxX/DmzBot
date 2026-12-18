// What a person who may not use a bot is shown of it, on a server, by every way out: lists, the team map, search and
// recall, attachments, webhooks, routines, Slack, rooms, reactions and the live stream over SSE and WebSocket.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const KEY = "synthetic-testing-key-0123456789abcdef";
type Bot = { id: string; threadId: string };
type Group = { id: string; threadId: string };
let server: IdentityServer, base: string;
let owner: string, ana: string, bia: string;
let pub: Bot, hr: Bot;
let mixed: Group, open: Group, payroll: Group, scout: Bot;
const ids = { image: "", avatar: "", routine: "", hook: "", message: "" };

const get = async (who: string, path: string) => (await server.answer("GET", path, who)).body;
const status = async (who: string, method: string, path: string, body?: unknown) => (await server.answer(method, path, who, {}, body)).status;
const makeBot = async (name: string, access: unknown) => {
  const made = await server.answer("POST", "/api/bots", owner, {}, { name, visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  const bot = made.body.bot as Bot;
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, access)).status).toBe(200);
  return bot;
};
const room = async (name: string, memberIds: string[]) => {
  const made = await server.answer("POST", "/api/groups", owner, {}, { name, memberIds });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.group as Group;
};
/** A request from outside as `answer` sends it, with the body and the answer as bytes. */
const raw = (method: string, path: string, cookie: string, type?: string, sent?: Buffer) => new Promise<{ status: number; text: string }>((resolve, reject) => {
  const url = new URL(path, base);
  const req = request(url, { method, headers: {
    host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", origin: "https://dmz.example.test", "sec-fetch-site": "same-origin", cookie,
    ...(sent ? { "content-type": type!, "content-length": String(sent.length) } : {}),
  } }, (res) => {
    let text = "";
    res.on("data", (chunk) => (text += chunk));
    res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
  });
  req.on("error", reject);
  req.end(sent);
});
const upload = async () => {
  const answer = await raw("POST", "/api/attachments", owner, "image/png", PNG);
  expect(answer.status, answer.text).toBe(201);
  return (JSON.parse(answer.text) as { path: string }).path;
};
const say = async (who: string, path: string, body: Record<string, unknown>) =>
  expect((await server.answer("POST", path, who, {}, { sendId: randomUUID(), ...body })).status).toBeLessThan(300);

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", DMZ_TEST_INTERNAL_CAPABILITY_KEY: KEY });
  base = /dmzbot server on (http:\/\/127\.0\.0\.1:\d+)/u.exec(server.output())![1]!;
  owner = server.ownerCookie();
  ana = server.cookieFor(["webhooks.create", "routines.create"]);
  bia = server.cookieFor(["webhooks.create", "routines.create"]);
  pub = await makeBot("Helpdesk Otter", { everyone: "chat", people: {} });
  // Shared with everyone at first, so it sits in a room with the helpdesk and talks there before it is restricted.
  hr = await makeBot("Payroll Zebra", { everyone: "chat", people: {} });
  mixed = await room("Pay questions", [pub.id, hr.id]);
  open = await room("Front desk", [pub.id]);
  await say(owner, `/api/groups/${mixed.id}/messages`, { text: "SECRET-ROOM-42 layoffs list", threadId: mixed.threadId });
  const routine = await server.answer("POST", "/api/routines", owner, {}, { name: "Payslips", botId: hr.id, prompt: "Prepare payslips.", enabled: false,
    schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 86_400_000 } });
  expect(routine.status, JSON.stringify(routine.body)).toBe(201);
  ids.routine = (routine.body.routine as { id: string }).id;
  const hook = await server.answer("POST", "/api/webhooks", owner, {}, { name: "Payroll feed", botId: hr.id, prompt: "Read it.", enabled: false });
  expect(hook.status, JSON.stringify(hook.body)).toBe(201);
  ids.hook = (hook.body.webhook as { id: string }).id;
  // A chat with a bot is one person's alone; what everyone who may use Payroll reads is its room.
  payroll = await room("Payroll room", [hr.id]);
  scout = await makeBot("Scout", { everyone: "chat", people: {} });
  const inThread = await upload();
  ids.image = inThread.split(/[\\/]/u).pop()!;
  await say(owner, `/api/groups/${payroll.id}/messages`, { text: `Salary sheet <attached-image path="${inThread}" />`, threadId: payroll.threadId });
  ids.avatar = (await upload()).split(/[\\/]/u).pop()!;
  expect((await server.answer("PATCH", `/api/bots/${hr.id}`, owner, {}, { avatarUrl: `/api/attachments/${ids.avatar}` })).status).toBe(200);
  const anaKey = ((await get(owner, "/api/team/people")).people as { key: string; email: string }[]).find((one) => one.email === "person1@example.test")!.key;
  const restricted = await server.answer("PUT", `/api/bots/${hr.id}/access`, owner, {}, { everyone: "none", people: { [anaKey]: "chat" } });
  expect(restricted.status, JSON.stringify(restricted.body)).toBe(200);
  ids.message = ((await get(owner, `/api/threads/${payroll.threadId}/messages`)).messages as { id: string }[])[0]!.id;
}, 120_000);
afterAll(async () => { await server?.stop(); });

const hidden = () => [hr.id, hr.threadId, mixed.id, mixed.threadId, payroll.id, payroll.threadId, "Payroll Zebra", "SECRET-ROOM-42", "Salary sheet"];
const expectNothingOfIt = (seen: unknown) => { for (const mark of hidden()) expect(JSON.stringify(seen)).not.toContain(mark); };

describe("a bot a person may not use", () => {
  it("is in none of their lists, their team map or their search", async () => {
    const hers = await get(ana, "/api/bots?messages=5") as { bots: Bot[] };
    expect(hers.bots.map((bot) => bot.id)).toContain(hr.id);
    const theirs = await get(bia, "/api/bots?messages=5") as { bots: Bot[]; groups: Group[] };
    expect(theirs.bots.map((bot) => bot.id)).toContain(pub.id);
    expect(theirs.groups.map((group) => group.id)).toContain(open.id);
    expectNothingOfIt(theirs);
    expectNothingOfIt(await get(bia, "/api/team-map"));
    expect((await get(ana, "/api/search?q=Salary")).hits).toEqual(expect.arrayContaining([expect.objectContaining({ threadId: payroll.threadId })]));
    expect((await get(bia, "/api/search?q=Salary")).hits).toEqual([]);
    expect((await get(bia, "/api/search?q=SECRET-ROOM-42")).hits).toEqual([]);
  });

  it("answers every route to it, its room and its files as one that does not exist", async () => {
    const read = [`/api/threads/${payroll.threadId}/messages`, `/api/attachments/${ids.image}`, `/api/attachments/${ids.avatar}`];
    for (const path of read) expect([path, (await raw("GET", path, ana)).status]).toEqual([path, 200]);
    const refused: Array<[string, string, unknown?]> = [
      ...read.map((path): [string, string] => ["GET", path]),
      ["GET", `/api/threads/${payroll.threadId}/export`],
      ["GET", `/api/threads/${mixed.threadId}/messages`],
      ["POST", `/api/threads/${payroll.threadId}/messages/${ids.message}/reactions`, { emoji: "👍" }],
      ["POST", `/api/bots/${hr.id}/messages`, { text: "hello", threadId: hr.threadId }],
      ["POST", `/api/groups/${payroll.id}/messages`, { text: "hi" }],
      ["GET", `/api/bots/${hr.id}/slack-management`],
      ["POST", `/api/bots/${hr.id}/interrupt`, { threadId: hr.threadId }],
      ["POST", `/api/bots/${hr.id}/read`, { threadId: hr.threadId }],
      ["POST", `/api/bots/${hr.id}/tasks`, { title: "mine" }],
      ["POST", `/api/bots/${hr.id}/respond`, { requestId: "x", behavior: "deny", threadId: hr.threadId }],
      ["POST", `/api/threads/${payroll.threadId}/respond`, { requestId: "x", behavior: "deny" }],
      ["PATCH", `/api/bots/${hr.id}`, { pinned: true }],
    ];
    for (const [method, path, body] of refused) expect([method, path, await status(bia, method, path, body)]).toEqual([method, path, 404]);
  });

  it("leaves its webhooks and routines off their lists, and cannot be given a new one", async () => {
    const listed = async (who: string, path: string, key: "webhooks" | "routines") => ((await get(who, path))[key] as { id: string }[]).map((one) => one.id);
    expect(await listed(owner, "/api/webhooks", "webhooks")).toContain(ids.hook);
    expect(await listed(owner, "/api/routines", "routines")).toContain(ids.routine);
    expect(await listed(bia, "/api/webhooks", "webhooks")).not.toContain(ids.hook);
    expect(await listed(bia, "/api/routines", "routines")).not.toContain(ids.routine);
    expect(await status(bia, "POST", `/api/routines/${ids.routine}/run`)).toBe(404);
    expect(await status(bia, "POST", "/api/routines", { name: "Mine", botId: hr.id, prompt: "x", schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 86_400_000 } })).toBe(404);
    const hook = await server.answer("POST", "/api/webhooks", bia, {}, { name: "Mine", botId: hr.id, prompt: "x" });
    expect(hook.status, JSON.stringify(hook.body)).toBeGreaterThanOrEqual(400);
    expect((await get(owner, "/api/webhooks")).webhooks).toHaveLength(1);
  });

  it("is not recalled to a bot they talk to", async () => {
    rmSync(server.dumpPath, { force: true });
    const opened = await server.answer("POST", `/api/bots/${pub.id}/tasks`, bia, {}, { title: "Bia" });
    const threadId = (opened.body.task as { threadId: string }).threadId;
    await say(bia, `/api/bots/${pub.id}/messages`, { text: "What have you been up to?", threadId });
    // The helpdesk sits in the room with Payroll. The capability read is that of Bia's own turn, not of a room's.
    let found = { status: 0, body: {} as Record<string, unknown> };
    await expect.poll(async () => {
      let token = "";
      try { token = existsSync(server.dumpPath) ? JSON.parse(readFileSync(server.dumpPath, "utf8")).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN : ""; } catch { token = ""; }
      const dumped = token ? readFileSync(server.dumpPath, "utf8") : "";
      if (dumped.includes("What have you been up to?")) found = await server.answer("GET", `/api/internal/session-search?fromBotId=${pub.id}&q=SECRET-ROOM-42`, undefined, { authorization: `Bearer ${token}` });
      return found.status;
    }, { timeout: 30_000 }).toBe(200);
    expect((found.body.hits as { threadId: string }[]).map((hit) => hit.threadId)).not.toContain(mixed.threadId);
    expect(JSON.stringify(found.body)).not.toContain("layoffs");
  }, 60_000);

  it("is not written about in a note kept from a room that fewer people can see", async () => {
    // The helpdesk sits in a room with Payroll, which is now Ana's alone: what the room says is not the helpdesk's to keep.
    const minted = await server.answer("POST", "/api/testing/internal-capability", undefined, { "x-dmzbot-test-capability": KEY }, { botId: pub.id, threadId: mixed.threadId });
    expect(minted.status, JSON.stringify(minted.body)).toBe(201);
    const note = await server.answer("POST", "/api/internal/memory/log", undefined, { authorization: `Bearer ${String(minted.body.token)}` }, { text: "SECRET-AFTER-77 noted" });
    expect(note.status, JSON.stringify(note.body)).toBe(403);
    expect(String(note.body.error)).toMatch(/visible to fewer people than you are/);
  });

  it.each(["SSE", "WebSocket"])("sends them nothing of it live over %s, reactions included", async (transport) => {
    const open_ = (who: string) => {
      if (transport === "SSE") {
        const reader = server.stream(who);
        return { frames: () => reader.events, ready: () => reader.waitFor((event) => event.event === "hello"), close: () => reader.close() };
      }
      const frames: unknown[] = [];
      const socket = new WebSocket(new URL("/api/events", base), { origin: "https://dmz.example.test", headers: { cookie: who, host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https" } });
      const hello = new Promise<void>((resolve, reject) => {
        socket.on("error", reject);
        socket.on("message", (data) => {
          const { frame } = JSON.parse(data.toString()) as { frame: { kind: string } };
          if (frame.kind === "hello") resolve();
          else if (frame.kind !== "ping") frames.push(frame);
        });
      });
      return { frames: () => frames, ready: () => hello, close: () => socket.terminate() };
    };
    const theirs = open_(bia), hers = open_(ana);
    try {
      await theirs.ready();
      await hers.ready();
      // Fresh rooms: a turn of the fake engine never ends, and a message to a busy room waits.
      const hisRoom = await room(`Bonus ${transport}`, [hr.id]), shared = await room(`Printers ${transport}`, [scout.id]);
      const secret = `Quarterly bonus plan ${transport}`;
      await say(owner, `/api/groups/${hisRoom.id}/messages`, { text: secret, threadId: hisRoom.threadId });
      expect(await status(ana, "POST", `/api/threads/${payroll.threadId}/messages/${ids.message}/reactions`, { emoji: transport === "SSE" ? "👍" : "👎", on: true })).toBe(200);
      // Sent after, on a bot both use: once it arrives, the ones before it would have.
      const after = `Printer help ${transport}`;
      await say(owner, `/api/groups/${shared.id}/messages`, { text: after, threadId: shared.threadId });
      await expect.poll(() => JSON.stringify(theirs.frames()), { timeout: 20_000 }).toContain(after);
      await expect.poll(() => JSON.stringify(hers.frames()), { timeout: 20_000 }).toContain(secret);
      expectNothingOfIt(theirs.frames());
      for (const mark of [hisRoom.id, hisRoom.threadId, secret]) expect(JSON.stringify(theirs.frames())).not.toContain(mark);
    } finally {
      theirs.close();
      hers.close();
    }
  }, 60_000);
});

describe("a bot made already restricted", () => {
  it("is never shown to a person it was not made for, however it came: made, or brought in with a team", async () => {
    const anaKey = ((await get(owner, "/api/team/people")).people as { key: string; email: string }[]).find((one) => one.email === "person1@example.test")!.key;
    const theirs = server.stream(bia);
    try {
      await theirs.waitFor((event) => event.event === "hello");
      const created = await server.answer("POST", "/api/bots", owner, {}, { name: "Layoffs Planning", visibility: "admins" });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const made = created.body.bot as Bot;
      expect((await server.answer("POST", "/api/bots", owner, {}, { name: "Bad", visibility: { people: ["nope"] } })).status).toBe(400);
      const manifest = { format: "dmzbot.team", version: 2, team: { name: "Copy", members: [{ key: "helper", name: "Copy helper", appearance: { color: "blue" } }] } };
      const importWith = (visibility: string) => server.answer("POST", `/api/teams/import?visibility=${encodeURIComponent(visibility)}`, owner, {}, manifest);
      const imported = await importWith(JSON.stringify({ people: [anaKey] }));
      expect(imported.status, JSON.stringify(imported.body)).toBe(201);
      const importedIds = (imported.body.bots as { id: string }[]).map((bot) => bot.id);
      expect(importedIds.length).toBeGreaterThan(0);
      expect((await importWith("nobody")).status).toBe(400);

      const hers = (await get(ana, "/api/bots?messages=0") as { bots: Bot[] }).bots.map((bot) => bot.id);
      for (const id of importedIds) expect(hers).toContain(id);
      expect(hers).not.toContain(made.id);
      const listed = (await get(owner, "/api/bots?messages=0") as { bots: Bot[] }).bots.map((bot) => bot.id);
      for (const id of [made.id, ...importedIds]) expect(listed).toContain(id);
      // Sent after, on a bot both use: once its line arrives, any line for the ones above would have.
      const shared = await room("Marker room", [scout.id]);
      await say(owner, `/api/groups/${shared.id}/messages`, { text: "Marker line", threadId: shared.threadId });
      await expect.poll(() => JSON.stringify(theirs.events), { timeout: 20_000 }).toContain("Marker line");
      const seen = JSON.stringify(theirs.events);
      for (const hiddenMark of [made.id, made.threadId, "Layoffs Planning", "Copy helper", ...importedIds]) expect(seen).not.toContain(hiddenMark);
      const bias = (await get(bia, "/api/bots?messages=0") as { bots: Bot[] }).bots.map((bot) => bot.id);
      for (const id of [made.id, ...importedIds]) expect(bias).not.toContain(id);
      for (const id of [made.id, ...importedIds]) expect((await server.answer("DELETE", `/api/bots/${id}`, owner)).status).toBe(200);
    } finally {
      theirs.close();
    }
  }, 90_000);
});
