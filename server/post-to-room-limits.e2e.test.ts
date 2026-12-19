// The ceilings on post_to_room on a server. post-to-room.test.ts holds them from a bot's private chat, which writes into no
// room on a server (PRIVATE_CHAT_ROOM_WRITE), so here each poster speaks from a room of its own.
import { expect, it, beforeAll, afterAll } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";

const CAPABILITY_KEY = "post-to-room-limits-fixture-key-000000";
let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;

beforeAll(async () => {
  fixture = await launchVerificationServer({ ...process.env, DMZ_TEST_INTERNAL_CAPABILITY_KEY: CAPABILITY_KEY }, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
}, 90_000);
afterAll(async () => { await fixture?.close(); });

const api = async (method: string, path: string, body?: unknown) => fixture.api!(method, path, body);
const ok = async (method: string, path: string, body?: unknown) => {
  const answer = await api(method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};

const room = async (name: string, memberIds: string[]) =>
  (await ok("POST", "/api/groups", { name, memberIds, setup: { bulletin: "", defaultResponder: { kind: "mentions" } } })).group as { id: string; threadId: string };
const personSays = async (roomId: string, text: string) => { await ok("POST", `/api/groups/${roomId}/messages`, { text }); };

/** A bot, and the room it speaks from, where the person has written so a turn there has someone behind it. */
const poster = async (name: string) => {
  const { bot } = await ok("POST", "/api/bots", { name });
  const desk = await room(`${name} desk`, [bot.id]);
  await personSays(desk.id, "your desk");
  return { id: bot.id as string, desk: desk.threadId };
};

const startTurn = async (botId: string, threadId: string): Promise<string> => {
  const minted = await fetch(`${fixture.info.url}/api/testing/internal-capability`, {
    method: "POST", headers: { "content-type": "application/json", "x-dmzbot-test-capability": CAPABILITY_KEY },
    body: JSON.stringify({ botId, threadId, kind: "agents" }),
  });
  expect(minted.status).toBe(201);
  return (await minted.json() as { token: string }).token;
};

const postAs = async (token: string, fromBotId: string, fromThreadId: string, groupId: string, message: string) => {
  const response = await fetch(`${fixture.info.url}/api/internal/post-to-room`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ fromBotId, fromThreadId, groupId, message }),
  });
  return { status: response.status, body: await response.json() as { error?: string } };
};
const post = async (from: { id: string; desk: string }, groupId: string, message: string) =>
  postAs(await startTurn(from.id, from.desk), from.id, from.desk, groupId, message);

const botLines = async (threadId: string) => ((await ok("GET", `/api/threads/${threadId}/messages`)).messages as Array<{ role: string }>)
  .filter((message) => message.role === "bot").length;

it("stops the room at its third bot post, and the person writing there re-arms it", async () => {
  const [one, two, three] = [await poster("Budget One"), await poster("Budget Two"), await poster("Budget Three")];
  const busy = await room("Busy room", [one.id, two.id, three.id]);
  expect((await post(one, busy.id, "first")).status).toBe(201);
  expect((await post(two, busy.id, "second")).status).toBe(201);
  const third = await post(three, busy.id, "third");
  expect(third.status).toBe(429);
  expect(third.body.error).toMatch(/ask the user/i);
  expect(third.body.error).toMatch(/do not retry/i);
  expect(await botLines(busy.threadId)).toBe(2);
  await personSays(busy.id, "thanks both");
  expect((await post(three, busy.id, "third")).status).toBe(201);
  expect(await botLines(busy.threadId)).toBe(3);
}, 90_000);

it("shuts the room on a three-bot ring, which no per-sender limit would see", async () => {
  const [a, b, c] = [await poster("Ring A"), await poster("Ring B"), await poster("Ring C")];
  const ring = await room("Ring room", [a.id, b.id, c.id]);
  expect((await post(a, ring.id, "one")).status).toBe(201);
  expect((await post(b, ring.id, "two")).status).toBe(201);
  await personSays(ring.id, "go on");
  expect((await post(c, ring.id, "three")).status).toBe(201);
  const closing = await post(a, ring.id, "four");
  expect(closing.status, JSON.stringify(closing.body)).toBe(429);
  expect(closing.body.error).toMatch(/loop/i);
  expect(closing.body.error).toMatch(/do not retry/i);
  const afterwards = await post(b, ring.id, "five");
  expect(afterwards.status).toBe(429);
  expect(afterwards.body.error).toMatch(/closed/i);
  expect(await botLines(ring.threadId)).toBe(3);
}, 90_000);

it("refuses an identical repost without spending the room's budget", async () => {
  const [bot, mate] = [await poster("Repeater"), await poster("Repeat Mate")];
  const echo = await room("Echo room", [bot.id, mate.id]);
  expect((await post(bot, echo.id, "same words")).status).toBe(201);
  const again = await post(bot, echo.id, "same words");
  expect(again.status).toBe(429);
  expect(again.body.error).toMatch(/already posted that exact message/i);
  expect(again.body.error).toMatch(/do not post it again/i);
  expect(await botLines(echo.threadId)).toBe(1);
}, 90_000);

it("stops a turn at its third room post, and the next turn may post again", async () => {
  const [one, mate] = [await poster("Turn Poster"), await poster("Turn Mate")];
  const turns = await room("Turn room", [one.id, mate.id]);
  const token = await startTurn(one.id, one.desk);
  for (const message of ["one", "two", "three"]) {
    const posted = await postAs(token, one.id, one.desk, turns.id, `post ${message}`);
    expect(posted.status, JSON.stringify(posted.body)).toBe(201);
    // the person answers each post, so the room's own ceiling never fires
    await personSays(turns.id, `noted ${message}`);
  }
  const fourth = await postAs(token, one.id, one.desk, turns.id, "post four");
  expect(fourth.status).toBe(429);
  expect(fourth.body.error).toContain("already posted 3 times this turn");
  expect(await startTurn(one.id, one.desk)).toBe(token);
  const next = await postAs(token, one.id, one.desk, turns.id, "post four");
  expect(next.status, JSON.stringify(next.body)).toBe(201);
}, 90_000);

it("refuses a room the sender is not a member of, and a source conversation it has no claim on", async () => {
  const [sender, insider, other] = [await poster("Post Outsider"), await poster("Post Insider"), await poster("Post Other")];
  const closed = await room("Members only", [insider.id, other.id]);
  const refused = await post(sender, closed.id, "let me in");
  expect(refused.status).toBe(403);
  expect(refused.body.error).toContain("not a member");
  const borrowed = await postAs(await startTurn(sender.id, sender.desk), sender.id, insider.desk, closed.id, "from a thread I do not own");
  expect(borrowed.status).toBe(403);
  expect(await botLines(closed.threadId)).toBe(0);
}, 90_000);

it("lists to a bot only the rooms it belongs to", async () => {
  const [scout, mate, third] = [await poster("Scout"), await poster("Scout Mate"), await poster("Third Wheel")];
  const mine = await room("My room", [scout.id, mate.id]);
  const theirs = await room("Their room", [mate.id, third.id]);
  const token = await startTurn(scout.id, scout.desk);
  const response = await fetch(`${fixture.info.url}/api/internal/rooms?fromBotId=${scout.id}&fromThreadId=${scout.desk}`, { headers: { authorization: `Bearer ${token}` } });
  expect(response.status).toBe(200);
  const ids = ((await response.json()) as { rooms: Array<{ id: string }> }).rooms.map((one) => one.id);
  expect(ids).toContain(mine.id);
  expect(ids, "a room the caller is not in was listed").not.toContain(theirs.id);
}, 90_000);

// What the local file post-to-room.test.ts proved about asking a peer from a room, and about listing a bot's rooms, from the
// room a bot speaks in on a server (its private chat writes into no room: PRIVATE_CHAT_ROOM_WRITE).
type Receipt = { botId: string; outcome: string; requestId: string };
const asTurn = async (from: { id: string; desk: string }, threadId: string, method: string, path: string, body?: Record<string, unknown>) => {
  const token = await startTurn(from.id, threadId);
  const response = await fetch(`${fixture.info.url}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) as Record<string, any> };
};
const textsOf = async (threadId: string) => (await ok("GET", `/api/threads/${threadId}/messages`)).messages as Array<{ role: string; kind: string; text?: string; tool?: { name: string }; comm?: { groupId: string; withName: string } }>;
const groupsNow = async () => (await ok("GET", "/api/bots?messages=0")).groups as Array<{ id: string; dm?: boolean; memberIds: string[]; name: string; members?: string[] }>;

it("lets a bot ask a peer while its source conversation is a room", async () => {
  const [asker, helper] = [await poster("Room Asker"), await poster("Room Helper")];
  const ask = await room("Ask room", [asker.id, helper.id]);
  const asked = await asTurn(asker, ask.threadId, "POST", "/api/internal/coordinate-bots", {
    fromBotId: asker.id, fromThreadId: ask.threadId, botIds: [helper.id], message: "what is the status?", consult: true,
  });
  expect(asked.status, JSON.stringify(asked.body)).toBe(200);
  expect(asked.body.error, `ask from a room was refused: ${JSON.stringify(asked.body)}`).toBeUndefined();
  const receipts = (asked.body.receipts ?? []) as Receipt[];
  expect(receipts).toHaveLength(1);
  expect(receipts[0]).toMatchObject({ botId: helper.id, outcome: "queued" });

  const rows = readHandoffs(fixture.info.dataDir);
  expect(rows.find((node) => node.id === receipts[0]!.requestId)).toMatchObject({
    botId: helper.id, groupId: ask.id, threadId: ask.threadId, mode: "consult", reply: "resume", text: "what is the status?", status: "queued",
  });
  expect(rows.find((node) => node.id === receipts[0]!.requestId)?.parentId).toBe(rows.find((node) => node.botId === asker.id && !node.parentId)?.id);
  const chip = (await textsOf(ask.threadId)).find((m) => m.kind === "activity" && m.tool?.name === "Sent to Room Helper");
  expect(chip?.comm).toMatchObject({ groupId: ask.id, withName: "Room Helper" });
  // It was put to the helper in the room, not in a conversation of the helper's own, and no bot-to-bot channel was made.
  expect(rows.filter((node) => node.botId === helper.id).map((node) => node.threadId)).toEqual([ask.threadId]);
  expect((await groupsNow()).find((group) => group.dm === true && group.memberIds.includes(asker.id) && group.memberIds.includes(helper.id))).toBeUndefined();
  await ok("POST", `/api/groups/${ask.id}/interrupt`, {});
}, 90_000);

it("refuses a conversation the sender does not belong to", async () => {
  const [outsider, insider, helper] = [await poster("Outsider"), await poster("Insider"), await poster("Private Helper")];
  const closed = await room("Closed room", [insider.id, helper.id]);
  const before = readHandoffs(fixture.info.dataDir).filter((node) => node.botId === helper.id).length;
  const throughRoom = await asTurn(outsider, closed.threadId, "POST", "/api/internal/coordinate-bots", {
    fromBotId: outsider.id, fromThreadId: closed.threadId, botIds: [helper.id], message: "let me in", consult: true,
  });
  expect(throughRoom.status).toBe(403);
  expect(String(throughRoom.body.error)).toContain("Coordination needs a room you are a member of, or your own conversation");
  const throughPeerTask = await asTurn(outsider, insider.desk, "POST", "/api/internal/coordinate-bots", {
    fromBotId: outsider.id, fromThreadId: insider.desk, botIds: [helper.id], message: "borrowing your thread", consult: true,
  });
  expect(throughPeerTask.status).toBe(403);
  expect(String(throughPeerTask.body.error)).toMatch(/does not belong to sender|your own conversation|no longer exists/);
  expect(readHandoffs(fixture.info.dataDir).filter((node) => node.botId === helper.id)).toHaveLength(before);
}, 90_000);

it("lists the rooms the caller belongs to, whichever departments their members are in, with their members' names", async () => {
  const [scout, mate, stranger, third] = [await poster("Lister"), await poster("Lister Mate"), await poster("Lister Stranger"), await poster("Lister Third")];
  const mine = await room("Lister room", [scout.id, mate.id]);
  const theirs = await room("Their room", [mate.id, third.id]);
  const mixed = await room("Mixed room", [scout.id, stranger.id]);
  const listed = await asTurn(scout, scout.desk, "GET", `/api/internal/rooms?fromBotId=${scout.id}&fromThreadId=${scout.desk}`);
  expect(listed.status, JSON.stringify(listed.body)).toBe(200);
  const rooms = (listed.body.rooms ?? []) as Array<{ id: string; members: string[] }>;
  const ids = rooms.map((one) => one.id);
  expect(ids).toContain(mine.id);
  expect(ids, "a room the caller is not in was listed").not.toContain(theirs.id);
  expect(ids, "a room mixing departments is a room like any other").toContain(mixed.id);
  expect(listed.body.unpostable).toEqual([]);
  expect(rooms.find((one) => one.id === mine.id)?.members).toEqual(["Lister", "Lister Mate"]);
}, 90_000);

it("lists no bot-to-bot channel after a consultation, and refuses a caller with no claim on the conversation", async () => {
  const [a, b] = [await poster("Pair A"), await poster("Pair B")];
  const together = await room("Pair room", [a.id, b.id]);
  const asked = await asTurn(a, together.threadId, "POST", "/api/internal/coordinate-bots", {
    fromBotId: a.id, fromThreadId: together.threadId, botIds: [b.id], message: "a quick question", consult: true,
  });
  expect(asked.status, JSON.stringify(asked.body)).toBe(200);
  const requestId = (asked.body.receipts as Receipt[])[0]!.requestId;
  // From a room the consultation waits for the asker's turn to park, so it stays queued here: the row is what matters.
  expect(readHandoffs(fixture.info.dataDir).find((node) => node.id === requestId)).toMatchObject({ botId: b.id, groupId: together.id, mode: "consult" });
  const listed = await asTurn(a, a.desk, "GET", `/api/internal/rooms?fromBotId=${a.id}&fromThreadId=${a.desk}`);
  const names = ((listed.body.rooms ?? []) as Array<{ name: string }>).map((one) => one.name);
  expect(names.some((name) => name.includes("⇄")), `a bot-to-bot channel was listed: ${names.join(", ")}`).toBe(false);
  expect((await groupsNow()).some((group) => group.dm === true)).toBe(false);
  expect((await asTurn(a, b.desk, "GET", `/api/internal/rooms?fromBotId=${a.id}&fromThreadId=${b.desk}`)).status).toBe(403);
}, 90_000);

it("writes a bot-authored message that starts nobody's turn, and refuses the room the sender is already speaking in", async () => {
  const [one, listener] = [await poster("Quiet Poster"), await poster("Quiet Listener")];
  const standup = (await ok("POST", "/api/groups", { name: "Quiet standup", memberIds: [one.id, listener.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: listener.id } } })).group as { id: string; threadId: string };
  const posted = await post(one, standup.id, "deploy is green");
  expect(posted.status, JSON.stringify(posted.body)).toBe(201);
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  const lines = await textsOf(standup.threadId);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ role: "bot", kind: "text", text: "deploy is green", from: { botId: one.id, name: "Quiet Poster" } });
  expect(((await ok("GET", "/api/bots?messages=0")).bots as Array<{ id: string; busy?: boolean }>).find((bot) => bot.id === listener.id)?.busy).toBeFalsy();
  const own = await postAs(await startTurn(one.id, standup.threadId), one.id, standup.threadId, standup.id, "hello again");
  expect(own.status).toBe(409);
  expect(String(own.body.error)).toContain("already speaking");
}, 90_000);
