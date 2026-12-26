// What a person who may not use a bot is shown of it, on a server, by every way out: lists, the team map, search and
// recall, attachments, webhooks, routines, Slack, rooms, reactions and the live stream over SSE and WebSocket.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";

import type { ProviderUse } from "../../shared/provider-use.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
type Bot = { id: string; threadId: string };
type Group = { id: string; threadId: string };
let server: IdentityServer, base: string;
let owner: string, ana: string, bia: string;
let anaKey = "", biaKey = "";
let holdDir = "";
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
  holdDir = mkdtempSync(join(tmpdir(), "dmz-search-hold-"));
  server = await startIdentityServer({
    FAKE_CLAUDE_MODE: "hang",
    // A message search that waits for the test to let it answer (server/testing/search-hold-hooks.mjs).
    DMZ_TEST_SEARCH_HOLD: join(holdDir, "hold"), NODE_OPTIONS: `--import ${pathToFileURL(join(import.meta.dirname, "..", "testing", "search-hold-hooks.mjs")).href}`,
  });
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
  const people = (await get(owner, "/api/team/people")).people as { key: string; email: string }[];
  anaKey = people.find((one) => one.email === "person1@example.test")!.key;
  biaKey = people.find((one) => one.email === "person2@example.test")!.key;
  const restricted = await server.answer("PUT", `/api/bots/${hr.id}/access`, owner, {}, { everyone: "none", people: { [anaKey]: "chat" } });
  expect(restricted.status, JSON.stringify(restricted.body)).toBe(200);
  ids.message = ((await get(owner, `/api/threads/${payroll.threadId}/messages`)).messages as { id: string }[])[0]!.id;
}, 120_000);
afterAll(async () => { await server?.stop(); rmSync(holdDir, { recursive: true, force: true }); });

const hidden = () => [hr.id, hr.threadId, mixed.id, mixed.threadId, payroll.id, payroll.threadId, "Payroll Zebra", "SECRET-ROOM-42", "Salary sheet"];
const expectNothingOfIt = (seen: unknown) => { for (const mark of hidden()) expect(JSON.stringify(seen)).not.toContain(mark); };

describe("a bot a person may not use", () => {
  it("is only counted, never named, to who manages the accounts and asks what still uses one", async () => {
    const manager = server.cookieFor(["providers.manage"]);
    const { inUse } = await get(manager, "/api/instances/in-use") as { inUse: Record<string, ProviderUse> };
    expect(inUse.claude!.bots.map((bot) => bot.name)).toEqual(expect.arrayContaining(["Helpdesk Otter", "Scout"]));
    expect(inUse.claude!.unseenBots).toBeGreaterThan(0);
    expectNothingOfIt(inUse);
    expect(await status(bia, "GET", "/api/instances/in-use")).toBe(403);
  });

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
    // Nor was it told of the room in the turn itself.
    for (const hidden of ["Pay questions", "SECRET-ROOM-42"]) expect(readFileSync(server.dumpPath, "utf8")).not.toContain(hidden);
  }, 60_000);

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

const settle = (ms = 500) => new Promise((resolve) => setTimeout(resolve, ms));
const restrictTo = async (bot: Bot, people: Record<string, string>) =>
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "none", people })).status).toBe(200);
const sharedBot = async (name: string, section?: string, by = owner) => {
  const made = await server.answer("POST", "/api/bots", by, {}, { name, ...(section ? { section } : {}), visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.bot as Bot;
};

describe("what a person who may not use a bot is sent beyond the lists", () => {
  it("shows a department only to who may use a bot in it, and no route sends who else may", async () => {
    const hushed = await sharedBot("Hushed Cat", "Hushed desk");
    await restrictTo(hushed, { [anaKey]: "chat" });
    expect(((await get(ana, "/api/bots?messages=0")).sections as string[])).toContain("Hushed desk");
    expect(((await get(bia, "/api/bots?messages=0")).sections as string[])).not.toContain("Hushed desk");
    // Payroll is shared with Ana and with a third person: what Ana is sent of it names neither the third nor anyone hidden.
    const carla = server.cookieFor([]);
    const { email } = (await server.answer("GET", "/api/identity/me", carla)).body.person as { email: string };
    const people = (await get(owner, "/api/team/people")).people as { key: string; email: string }[];
    const carlaKey = people.find((one) => one.email === email)!.key;
    const biaEmail = people.find((one) => one.key === biaKey)!.email;
    await restrictTo(hr, { [anaKey]: "chat", [carlaKey]: "chat" });
    try {
      const task = await server.answer("POST", `/api/bots/${hr.id}/tasks`, ana, {}, { title: "Ana's thread" });
      expect(task.status, JSON.stringify(task.body)).toBe(201);
      const answers = [
        ["display", await server.answer("PATCH", `/api/bots/${hr.id}`, ana, {}, { pinned: true })],
        ["profile", await server.answer("PATCH", `/api/bots/${hr.id}/profile`, ana, {}, { title: "Payroll desk" })],
        ["task", task],
        ["list", await server.answer("GET", "/api/bots?messages=0", ana)],
        ["rooms", await server.answer("GET", "/api/bots?messages=5", ana)],
      ] as const;
      for (const [route, answer] of answers) {
        expect(answer.status, `${route}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
        const shown = [answer.body.bot, ...((answer.body.bots as unknown[] | undefined) ?? []), ...((answer.body.groups as unknown[] | undefined) ?? [])]
          .filter((one): one is Record<string, unknown> => Boolean(one) && typeof one === "object");
        expect(shown.length, route).toBeGreaterThan(0);
        for (const one of shown) for (const field of ["visibility", "audienceFloor"]) expect(one[field], `${route}: ${field}`).toBeUndefined();
        for (const other of [carlaKey, email, biaKey, biaEmail]) expect(JSON.stringify(answer.body), `${route} names someone else`).not.toContain(other);
      }
    } finally {
      await restrictTo(hr, { [anaKey]: "chat" });
    }
  }, 60_000);

  it("answers more routes to it, its routines, room and files as one that does not exist", async () => {
    const hrMessage = ids.message;
    const hers = [`/api/threads/${payroll.threadId}/messages?around=${hrMessage}`, `/api/threads/${payroll.threadId}/export?format=json`];
    for (const path of hers) expect([path, (await raw("GET", path, ana)).status]).toEqual([path, 200]);
    const refused: Array<[string, string, unknown?]> = [
      ...hers.map((path): [string, string] => ["GET", path]),
      ["GET", `/api/threads/${payroll.threadId}/messages/${hrMessage}/image`],
      ["GET", `/api/threads/${payroll.threadId}/messages/${hrMessage}/tool`],
      ["POST", `/api/threads/${payroll.threadId}/respond`, { requestId: "x", behavior: "deny" }],
      ["POST", `/api/bots/${hr.id}/tasks`, { title: "mine" }],
      ["POST", `/api/bots/${hr.id}/read`, { threadId: hr.threadId }],
      ["POST", `/api/bots/${hr.id}/interrupt`, { threadId: hr.threadId }],
      ["POST", `/api/bots/${hr.id}/respond`, { requestId: "x", behavior: "deny", threadId: hr.threadId }],
      ["PATCH", `/api/bots/${hr.id}`, { pinned: true }],
      ["POST", `/api/groups/${mixed.id}/read`],
      ["POST", `/api/groups/${mixed.id}/messages`, { text: "hi" }],
      ["PATCH", `/api/groups/${mixed.id}`, { name: "mine now" }],
      ["PATCH", `/api/routines/${ids.routine}`, { enabled: true }],
      ["POST", `/api/routines/${ids.routine}/run`],
      ["DELETE", `/api/routines/${ids.routine}`],
      ["GET", `/api/search?q=Zebra&threadId=${hr.threadId}`],
    ];
    for (const [method, path, body] of refused) {
      const answer = await server.answer(method, path, bia, {}, body);
      expect([method, path, answer.status, JSON.stringify(answer.body)]).toEqual([method, path, 404, expect.not.stringContaining("forbidden")]);
    }
    // Nothing of that was done: the routine and the room are as the owner left them.
    expect(((await get(owner, "/api/routines")).routines as { id: string; enabled: boolean }[]).find((one) => one.id === ids.routine)!.enabled).toBe(false);
    expect(((await get(owner, "/api/bots?messages=0")).groups as { id: string; name: string }[]).find((one) => one.id === mixed.id)!.name).toBe("Pay questions");
  });

  it("marks as seen only the failed routine runs a person may see", async () => {
    // A routine and its runs are their author's: Bia's own two routines, one on a bot she then stops being allowed to use.
    const failing = async (name: string) => {
      const made = await sharedBot(name, "Ops");
      expect((await server.answer("PATCH", `/api/bots/${made.id}`, owner, {}, { modelSelection: { instanceId: "missing-instance", model: "fake-model" } })).status).toBe(200);
      expect((await server.answer("PUT", `/api/bots/${made.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
      const routine = await server.answer("POST", "/api/routines", bia, {}, { name: `${name} sweep`, botId: made.id, prompt: `SECRET-${name}`, enabled: false,
        schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 86_400_000 } });
      expect(routine.status, JSON.stringify(routine.body)).toBe(201);
      const started = await server.answer("POST", `/api/routines/${(routine.body.routine as { id: string }).id}/run`, bia);
      expect(started.status, JSON.stringify(started.body)).toBeLessThan(300);
      return { bot: made, routine: (routine.body.routine as { id: string }).id };
    };
    const hidden = await failing("Ledger Lynx");
    const shown = await failing("Lobby Llama");
    type Run = { routineId: string; status: string; seenAt?: number };
    const runOf = async (routineId: string) => ((await get(bia, "/api/routines")).runs as Run[]).find((run) => run.routineId === routineId);
    await expect.poll(async () => [(await runOf(hidden.routine))?.status, (await runOf(shown.routine))?.status], { timeout: 30_000 }).toEqual(["failed", "failed"]);
    await restrictTo(hidden.bot, { [anaKey]: "chat" });

    const swept = await server.answer("POST", "/api/routine-runs/seen-all", bia);
    expect(swept.status, JSON.stringify(swept.body)).toBe(200);
    expect((swept.body.runs as Run[]).map((run) => run.routineId)).toContain(shown.routine);
    expect(JSON.stringify(swept.body)).not.toContain(hidden.routine);
    expect(JSON.stringify(swept.body)).not.toContain("SECRET-Ledger Lynx");
    expect((await runOf(shown.routine))!.seenAt).toEqual(expect.any(Number));
    // Out of Bia's sight, the run is still unseen; it is seen once the bot is hers to use again.
    const unseen = ((await get(owner, "/api/routines")).runs as Run[]).find((run) => run.routineId === hidden.routine);
    expect(unseen?.seenAt).toBeUndefined();
    expect((await server.answer("PUT", `/api/bots/${hidden.bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    expect(((await server.answer("POST", "/api/routine-runs/seen-all", bia)).body.runs as Run[]).map((run) => run.routineId)).toContain(hidden.routine);
    expect((await runOf(hidden.routine))!.seenAt).toEqual(expect.any(Number));
  }, 90_000);

  it("withdraws real scan results when an audience changes before the response", async () => {
    const hold = join(holdDir, "hold");
    let pending: ReturnType<typeof server.answer> | undefined;
    try {
      expect((await get(ana, "/api/search?q=Salary")).hits).toEqual(expect.arrayContaining([expect.objectContaining({ threadId: payroll.threadId })]));
      writeFileSync(hold, "fixture only");
      let finished = false;
      pending = server.answer("GET", "/api/search?q=Salary", ana).finally(() => { finished = true; });
      await expect.poll(() => existsSync(`${hold}.ready`), { timeout: 10_000 }).toBe(true);
      // The worker already found the private row; only delivery is held, so this cannot pass because the change beat the search.
      expect(JSON.parse(readFileSync(`${hold}.ready`, "utf8"))).toEqual(expect.arrayContaining([expect.objectContaining({ threadId: payroll.threadId })]));
      await restrictTo(hr, {});
      expect(finished).toBe(false);
      rmSync(hold);
      const result = await pending;
      expect(result.status).toBe(200);
      expect(result.body.hits).toEqual([]);
    } finally {
      rmSync(hold, { force: true });
      rmSync(`${hold}.ready`, { force: true });
      await pending;
      await restrictTo(hr, { [anaKey]: "chat" });
    }
  }, 40_000);

  it("never shows a person a bot made, or imported, already restricted", async () => {
    const watcher = server.stream(bia);
    await watcher.waitFor((event) => event.event === "hello");
    const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Layoffs Planning", visibility: "admins" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const plain = await server.answer("POST", "/api/bots", owner, {}, { name: "Layoffs Sketch" });
    expect(plain.status, JSON.stringify(plain.body)).toBe(201);
    expect((await server.answer("POST", "/api/bots", owner, {}, { name: "Bad", visibility: { people: ["nope"] } })).status).toBe(400);
    const file = { format: "dmzbot.team", version: 2, team: { name: "Copy", members: [{ key: "helper", name: "Copy helper", appearance: { color: "blue" } }] } };
    const imported = await server.answer("POST", `/api/teams/import?visibility=${encodeURIComponent(JSON.stringify({ people: [anaKey] }))}`, owner, {}, file);
    expect(imported.status, JSON.stringify(imported.body)).toBe(201);
    expect((await server.answer("POST", "/api/teams/import?visibility=nobody", owner, {}, file)).status).toBe(400);
    const importedIds = (imported.body.bots as Bot[]).map((one) => one.id);
    const madeIds = [(made.body.bot as Bot).id, (plain.body.bot as Bot).id];
    await settle();
    const seen = JSON.stringify(watcher.events);
    for (const hidden of [...madeIds, ...importedIds, "Layoffs Planning", "Layoffs Sketch", "Copy helper"]) expect(seen).not.toContain(hidden);
    const list = ((await get(bia, "/api/bots?messages=0")).bots as Bot[]).map((one) => one.id);
    for (const id of [...madeIds, ...importedIds]) expect(list).not.toContain(id);
    expect(((await get(ana, "/api/bots?messages=0")).bots as Bot[]).map((one) => one.id)).toEqual(expect.arrayContaining(importedIds));
    for (const id of [...madeIds, ...importedIds]) await server.answer("DELETE", `/api/bots/${id}`, owner);
  }, 60_000);

  it("gives a bot a restricted coordinator makes the coordinator's own audience, and no card of its own at Ask", async () => {
    const board = await sharedBot("Board Heron", "People");
    expect((await server.answer("PATCH", `/api/bots/${board.id}`, owner, {}, { approvalMode: "ask" })).status).toBe(200);
    const unit = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Board" })).body as { unit: { id: string } }).unit.id;
    const me = ((await get(owner, "/api/identity/me")).person as { id: string }).id;
    expect((await server.answer("PUT", `/api/org/units/${unit}/people/${me}`, owner, {}, { role: "responsible" })).status).toBe(200);
    expect((await server.answer("PUT", `/api/bots/${board.id}/unit`, owner, {}, { unitId: unit })).status).toBe(200);
    expect((await server.answer("PUT", `/api/org/units/${unit}/coordinator`, owner, {}, { botId: board.id })).status).toBe(200);
    await restrictTo(board, {});
    const watcher = server.stream(bia);
    await watcher.waitFor((event) => event.event === "hello");
    rmSync(server.dumpPath, { force: true });
    expect((await server.answer("POST", `/api/bots/${board.id}/messages`, owner, {}, { text: "Make a modeler", threadId: board.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    let token = "";
    await expect.poll(() => {
      try { token = existsSync(server.dumpPath) ? JSON.parse(readFileSync(server.dumpPath, "utf8")).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN : ""; } catch { token = ""; }
      return token;
    }, { timeout: 30_000 }).not.toBe("");
    const engine = ((await get(owner, "/api/instances")).instances as { instanceId: string; models: { default: string } }[]).find((one) => one.instanceId === "claude")!;
    const created = await server.answer("POST", "/api/internal/create-bot", undefined, { authorization: `Bearer ${token}` },
      { name: "Layoff Modeler", role: "Models RIF scenarios", instructions: "SECRET-INSTR model the reduction", modelSelection: { instanceId: "claude", model: engine.models.default } });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.state).toBe("applied");
    const madeId = String(created.body.id);
    const mine = ((await get(owner, "/api/bots?messages=0")).bots as { id: string; yourAccess?: string }[]).find((one) => one.id === madeId);
    expect(mine, "the owner sees what their Chief made").toBeTruthy();
    await settle();
    for (const who of [bia, ana]) expect(((await get(who, "/api/bots?messages=0")).bots as Bot[]).map((one) => one.id)).not.toContain(madeId);
    for (const hidden of [madeId, "Layoff Modeler", "SECRET-INSTR"]) expect(JSON.stringify(watcher.events)).not.toContain(hidden);
    await server.answer("DELETE", `/api/bots/${madeId}`, owner);
  }, 90_000);

  it("keeps bots with different audiences from reaching each other", async () => {
    const payrollTwo = await sharedBot("Payroll Lynx", "People"), benefits = await sharedBot("Benefits Lynx", "People"), board = await sharedBot("Board Lynx", "People");
    await restrictTo(payrollTwo, { [anaKey]: "chat" });
    await restrictTo(benefits, { [anaKey]: "chat" });
    await restrictTo(board, {});
    const roster = async (id: string) => JSON.stringify((await server.answer("GET", `/api/bots/${id}/system-prompt`, owner)).body);
    expect(await roster(payrollTwo.id)).toContain("Benefits Lynx");
    expect(await roster(payrollTwo.id)).not.toContain("Board Lynx");
    expect(await roster(board.id)).not.toContain("Payroll Lynx");
    // Shared with everyone, the board is still not a teammate of a bot only Ana may use.
    expect((await server.answer("PUT", `/api/bots/${board.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    expect(await roster(payrollTwo.id)).not.toContain("Board Lynx");
  }, 60_000);

  it("keeps what a bot hears in a room fewer people see out of its own memory", async () => {
    const wide = await sharedBot("Memory Wren"), narrow = await sharedBot("Memory Rook");
    const hall = await room("Memory room", [wide.id, narrow.id]);
    await restrictTo(narrow, { [anaKey]: "chat" });
    rmSync(server.dumpPath, { force: true });
    await say(owner, `/api/groups/${hall.id}/messages`, { text: "@Memory Wren note SECRET-AFTER-77", threadId: hall.threadId });
    let token = "";
    await expect.poll(() => {
      try { token = existsSync(server.dumpPath) ? JSON.parse(readFileSync(server.dumpPath, "utf8")).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN : ""; } catch { token = ""; }
      return token;
    }, { timeout: 30_000 }).not.toBe("");
    const note = await server.answer("POST", "/api/internal/memory/log", undefined, { authorization: `Bearer ${token}` }, { text: "SECRET-AFTER-77 noted" });
    expect([note.status, String(note.body.error)]).toEqual([403, expect.stringMatching(/visible to fewer people than you are/)]);
  }, 60_000);

  it("never widens a room because a restricted bot left it; only an admin's reset does", async () => {
    // A room of its own: the floor only ever narrows, so another test's narrowing must not be in it.
    const [wide, narrow] = [await sharedBot("Floor Wren"), await sharedBot("Floor Rook")];
    const hall = await room("Floor room", [wide.id, narrow.id]);
    await restrictTo(narrow, { [anaKey]: "chat" });
    const reader = async (who: string) => (await get(who, "/api/bots?messages=0")).groups as { id: string; audienceFloor?: unknown }[];
    expect(await status(bia, "GET", `/api/threads/${hall.threadId}/messages`)).toBe(404);
    // The restricted bot leaves, and the room does not become everyone's.
    const left = await server.answer("PATCH", `/api/groups/${hall.id}`, owner, {}, { memberIds: [wide.id] });
    expect(left.status, JSON.stringify(left.body)).toBe(200);
    expect(await status(bia, "GET", `/api/threads/${hall.threadId}/messages`)).toBe(404);
    expect((await reader(bia)).map((one) => one.id)).not.toContain(hall.id);
    // The floor is the audience the room held: Ana and the bot's own person, never Bia.
    const floor = (await reader(owner)).find((one) => one.id === hall.id)!.audienceFloor as { people: string[] };
    expect(floor.people).toContain(anaKey);
    expect(floor.people).not.toContain(biaKey);
    expect(floor.people).toHaveLength(2);
    expect(await status(ana, "GET", `/api/threads/${hall.threadId}/messages`)).toBe(200);
    expect(JSON.stringify(await reader(ana))).not.toContain("audienceFloor");
    expect(await status(ana, "PATCH", `/api/groups/${hall.id}`, { resetAudience: true })).toBe(403);
    expect(await status(bia, "GET", `/api/threads/${hall.threadId}/messages`)).toBe(404);
    expect(await status(owner, "PATCH", `/api/groups/${hall.id}`, { resetAudience: true })).toBe(200);
    expect(await status(bia, "GET", `/api/threads/${hall.threadId}/messages`)).toBe(200);
    await expect.poll(async () => ((await get(owner, "/api/admin-activity?what=visibility")).entries as { action: string; target?: { id: string }; before?: unknown; after?: unknown }[])
      .find((entry) => entry.action === "room.audience-reset" && entry.target?.id === hall.id), { timeout: 10_000 })
      .toMatchObject({ before: { audienceFloor: { people: expect.arrayContaining([anaKey]) } }, after: { audienceFloor: "everyone" } });
  }, 60_000);

  it("refuses to mix audiences in a room, however it is made or changed", async () => {
    const answer = await server.answer("POST", "/api/groups", owner, {}, { name: "Another mix", memberIds: [pub.id, hr.id] });
    expect(answer.status, JSON.stringify(answer.body)).toBe(400);
    expect(String(answer.body.error)).toMatch(/Bots in one room must be visible to the same people\. .+ and .+ are not/);
    const added = await server.answer("PATCH", `/api/groups/${open.id}`, owner, {}, { memberIds: [pub.id, hr.id] });
    expect(added.status, JSON.stringify(added.body)).toBe(400);
    expect(String(added.body.error)).toMatch(/Bots in one room must be visible to the same people/);
  }, 30_000);
});

describe("a reaction in a room, on a server whose engine answers", () => {
  let rx: IdentityServer, chief: string, one: string, two: string, watcher: string;
  let hall: Group, answer: { id: string };
  const keyOf = async (cookie: string) => {
    const { email } = (await rx.answer("GET", "/api/identity/me", cookie)).body.person as { email: string };
    return ((await rx.answer("GET", "/api/team/people", chief)).body.people as { key: string; email: string }[]).find((entry) => entry.email === email)!.key;
  };
  const react = (who: string, emoji: string) => rx.answer("POST", `/api/threads/${hall.threadId}/messages/${answer.id}/reactions`, who, {}, { emoji, on: true });
  type Line = { id: string; role: string; kind: string; text?: string; reaction?: string; replyToId?: string; sender?: { name?: string } };
  const lines = async () => (await rx.answer("GET", `/api/threads/${hall.threadId}/messages`, chief)).body.messages as Line[];

  beforeAll(async () => {
    rx = await startIdentityServer();
    [chief, one, two, watcher] = [rx.ownerCookie(), rx.cookieFor([]), rx.cookieFor([]), rx.cookieFor([])];
    const made = await rx.answer("POST", "/api/bots", chief, {}, { name: "Reactor", visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
    const bot = made.body.bot as Bot;
    expect((await rx.answer("PUT", `/api/bots/${bot.id}/access`, chief, {}, { everyone: "chat", people: {} })).status).toBe(200);
    const group = await rx.answer("POST", "/api/groups", chief, {}, { name: "Early desk", memberIds: [bot.id], setup: { bulletin: "", defaultResponder: { kind: "everyone" } } });
    expect(group.status, JSON.stringify(group.body)).toBe(201);
    hall = group.body.group as Group;
    expect((await rx.answer("POST", `/api/groups/${hall.id}/messages`, chief, {}, { text: "Shall we open the desk early?", threadId: hall.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    for (let wait = 0; wait < 120 && !(await lines()).some((line) => line.role === "bot" && line.kind === "text" && line.text); wait++) await new Promise((done) => setTimeout(done, 500));
    answer = (await lines()).findLast((line) => line.role === "bot" && line.kind === "text" && line.text)!;
  }, 180_000);
  afterAll(async () => { await rx?.stop(); });

  it("keeps each person's reaction their own, sends each 👍 as that person's reply and a 👎 quietly, and streams it to who sees the thread", async () => {
    const stream = rx.stream(watcher);
    await stream.waitFor((event) => event.event === "hello");
    const [oneKey, twoKey] = [await keyOf(one), await keyOf(two)];
    expect(oneKey).not.toBe(twoKey);
    const first = await react(one, "👍");
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.delivery).toBe("started");
    const second = await react(two, "👍");
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(((second.body.message as { reactions: { emoji: string; by: string }[] }).reactions).map((one_) => [one_.by, one_.emoji])).toEqual([[oneKey, "👍"], [twoKey, "👍"]]);
    const changed = await react(one, "👎");
    expect(changed.body.delivery).toBe("noted");
    expect(((changed.body.message as { reactions: { emoji: string; by: string }[] }).reactions).map((one_) => [one_.by, one_.emoji])).toEqual([[twoKey, "👍"], [oneKey, "👎"]]);
    await stream.waitFor((event) => event.event === "message.patch" && (event.data.message as { id: string; reactions?: { by: string; emoji: string }[] }).id === answer.id
      && Boolean((event.data.message as { reactions?: { by: string; emoji: string }[] }).reactions?.some((one_) => one_.by === oneKey && one_.emoji === "👎")), 30_000);
    // Each 👍 went to the bot as that person's reply; the 👎 went to no one.
    await expect.poll(async () => (await lines()).filter((line) => line.reaction && line.replyToId === answer.id).map((line) => [line.reaction, line.sender?.name]).length, { timeout: 60_000 }).toBe(2);
    const sent = (await lines()).filter((line) => line.reaction && line.replyToId === answer.id);
    expect(sent.map((line) => line.reaction)).toEqual(["👍", "👍"]);
    expect(new Set(sent.map((line) => line.sender?.name)).size).toBe(2);
  }, 120_000);
});
