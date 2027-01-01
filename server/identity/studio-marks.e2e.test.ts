// What a bot changed, told to the screen of who asked (2026-12-27-91), on the real server in server mode.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type EventStreamReader, type IdentityServer } from "../testing/identity-server.ts";
import { seedIdentity } from "../testing/server-fixture.ts";
import { studioToolBench } from "../testing/studio-tool.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-studio-marks-")), dump = join(folder, "spawn.json");
let server: IdentityServer, owner: string, other: string, till: string;
const { call, ok, turnOf, release } = studioToolBench(() => server, dump);
const pause = (paused: boolean) => ({ op: "pause", node: `bot:${till}`, paused });
const marked = (stream: EventStreamReader) => stream.events.filter(({ event }) => event === "studio-mark");

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie(); other = server.cookieFor(["org.manage"]);
  till = (await ok(owner, "POST", "/api/bots", { name: "Caixa Reservado" })).bot.id;
}, 120_000);
afterEach(release);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

it("tells only who asked, by an id with no name, and only of what a bot did", async () => {
  const turn = await turnOf(owner, "stop the till"), mine = server.stream(owner), theirs = server.stream(other);
  await ok(owner, "POST", "/api/studio/apply", { operations: [pause(true)] });
  await ok(owner, "POST", "/api/studio/apply", { operations: [pause(false)] });
  expect((await turn.change(pause(true))).status).toBe(201);
  const frame = await mine.waitFor(({ event }) => event === "studio-mark");
  // A later frame has reached the other's stream, so the mark would have reached it before.
  await ok(owner, "POST", "/api/studio/apply", { operations: [pause(false)] });
  await theirs.waitFor(({ event, data }) => event === "studio" && Number(data.seq) > Number(frame.data.seq));
  expect([marked(mine).length, marked(theirs).length]).toEqual([1, 0]);
  expect(Object.keys(frame.data).sort()).toEqual(["id", "kind", "seq"]);

  const path = `/api/studio/marks/${frame.data.id as string}`;
  expect(await ok(owner, "GET", path)).toMatchObject({ id: frame.data.id, nodes: [`bot:${till}`], undo: { change: expect.any(String) }, request: expect.any(String), lines: [expect.stringContaining("Caixa")] });
  expect((await call(other, "GET", path)).status).toBe(404);
  mine.close(); theirs.close();
}, 90_000);

it("marks what a card applied at once too, undone by the card itself", async () => {
  const turn = await turnOf(owner, "give the till a title"), mine = server.stream(owner);
  const set = await turn.internal("POST", "app-settings", { action: "set", id: "bots.settings", value: JSON.stringify({ botId: till, title: "Till" }) });
  expect(set.status, JSON.stringify(set.body)).toBe(200);
  const frame = await mine.waitFor(({ event }) => event === "studio-mark");
  const mark = await ok(owner, "GET", `/api/studio/marks/${frame.data.id as string}`);
  expect(mark).toMatchObject({ nodes: [`bot:${till}`], undo: { threadId: turn.threadId, requestId: expect.any(String) }, request: expect.any(String) });
  await ok(owner, "POST", `/api/threads/${turn.threadId}/undo`, { requestId: mark.undo.requestId });
  mine.close();
}, 90_000);

it("shows on the card what was taken back from the map", async () => {
  const turn = await turnOf(owner, "stop the till again"), mine = server.stream(owner);
  const done = await turn.change(pause(true));
  expect(done.status, JSON.stringify(done.body)).toBe(201);
  const frame = await mine.waitFor(({ event }) => event === "studio-mark");
  const { undo } = await ok(owner, "GET", `/api/studio/marks/${frame.data.id as string}`);
  expect(undo).toEqual({ change: expect.any(String), threadId: turn.threadId, requestId: done.body.requestId });
  await ok(owner, "POST", `/api/threads/${undo.threadId}/undo`, { requestId: undo.requestId });
  expect((await turn.card(undo.requestId)).undone).toBe(true);
  mine.close();
}, 90_000);

/** What a screen left open gets of a change: a change of who sees what ends its stream, and it comes back from the last
 * frame it had, as the app's does. */
async function told(change: () => Promise<unknown>, meanwhile: () => Promise<unknown> = async () => {}) {
  const first = server.stream(owner), hello = await first.waitFor(({ event }) => event === "hello");
  await change();
  await first.closed(5_000);
  await meanwhile();
  const back = server.stream(owner, `?since=${encodeURIComponent(hello.data.cursor as string)}`);
  await back.waitFor(({ event }) => event === "hello");
  // A later frame has reached it, so what it was owed would have.
  await ok(owner, "POST", "/api/studio/apply", { operations: [pause(true)] });
  await back.waitFor(({ event }) => event === "studio");
  // By id: a notice that did arrive is told again to one that comes back from before it, and the screen takes it once.
  const frames = [...new Map([...marked(first), ...marked(back)].map((one) => [one.data.id, one])).values()];
  back.close();
  await ok(owner, "POST", "/api/studio/apply", { operations: [pause(false)] });
  return frames;
}
const nodesOfMark = async (frames: { data: Record<string, unknown> }[]) => Promise.all(frames.map(async ({ data }) => (await ok(owner, "GET", `/api/studio/marks/${data.id as string}`)).nodes));
const personKey = async (cookie: string): Promise<string> => {
  const { email } = (await ok(cookie, "GET", "/api/identity/me")).person;
  return (await ok(owner, "GET", "/api/team/people")).people.find((one: { email: string }) => one.email === email).key;
};
/** A group with a responsible, a member and a bot of its own. */
async function grouped(name: string) {
  const unit = (await ok(owner, "POST", "/api/org/units", { name })).unit.id as string;
  const member = server.cookieFor([]), { id, email } = (await ok(member, "GET", "/api/identity/me")).person;
  await ok(owner, "PUT", `/api/org/units/${unit}/people/${(await ok(server.cookieFor([]), "GET", "/api/identity/me")).person.id}`, { role: "responsible" });
  await ok(owner, "PUT", `/api/org/units/${unit}/people/${id}`, { role: "member" });
  const bot = (await ok(owner, "POST", "/api/bots", { name: `Bot ${name}` })).bot.id as string;
  await ok(owner, "PUT", `/api/bots/${bot}/unit`, { unitId: unit });
  return { unit, email, bot };
}
const propose = (turn: Awaited<ReturnType<typeof turnOf>>, org: object) => turn.internal("POST", "team-setup-requests", { fromBotId: turn.botId, fromThreadId: turn.threadId, plan: { reason: "Asked", org: [org] } });
const applied = (answer: { status: number; body: unknown }) => expect(answer, JSON.stringify(answer.body)).toMatchObject({ status: 201, body: { state: "applied" } });

it("tells the mark again to a screen whose stream a change of who uses a bot ended", async () => {
  const person = await personKey(server.cookieFor([]));
  await ok(owner, "PUT", `/api/bots/${till}/access`, { everyone: "none", people: { [person]: "chat" } });
  const turn = await turnOf(owner, "take them off the till");
  const frames = await told(async () => expect((await turn.change({ op: "set_bot_audience", bot: till, people: [{ id: person, level: "none" }] })).status).toBe(201));
  expect(await nodesOfMark(frames)).toEqual([[`bot:${till}`]]);
  expect(Object.keys(frames[0]!.data).sort()).toEqual(["id", "kind", "seq"]);
}, 90_000);

it("tells nothing again to a script's stream of the same person", async () => {
  const { token } = seedIdentity({ dataDir: dirname(server.dumpPath), people: [{ profile: "owner", email: "owner@example.test" }] })[0]!;
  const person = await personKey(server.cookieFor([]));
  await ok(owner, "PUT", `/api/bots/${till}/access`, { everyone: "none", people: { [person]: "chat" } });
  const turn = await turnOf(owner, "take them off the till, a script watching"), first = server.stream(owner);
  const since = encodeURIComponent((await first.waitFor(({ event }) => event === "hello")).data.cursor as string);
  expect((await turn.change({ op: "set_bot_audience", bot: till, people: [{ id: person, level: "none" }] })).status).toBe(201);
  await first.closed(5_000);
  const script = server.stream("", `?since=${since}`, { authorization: `Bearer ${token}` }), back = server.stream(owner, `?since=${since}`);
  await back.waitFor(({ event }) => event === "studio-mark");
  await script.waitFor(({ event }) => event === "hello");
  // A later frame both take has reached the script's, so the notice would have.
  await ok(owner, "PATCH", "/api/config", { language: "en" });
  await script.waitFor(({ event }) => event === "config");
  expect(marked(script)).toEqual([]);
  script.close(); back.close();
}, 90_000);

it("reaches the open screen after a person is taken out of a group", async () => {
  const { unit, email } = await grouped("Sul");
  const turn = await turnOf(owner, "take them out of the group");
  const frames = await told(async () => applied(await propose(turn, { op: "remove_person", group: "Sul", person: email })));
  expect(await nodesOfMark(frames)).toEqual([[`unit:${unit}`]]);
}, 90_000);

it("reaches the open screen after a bot is taken out of a group", async () => {
  const { bot } = await grouped("Norte");
  const turn = await turnOf(owner, "take the bot out of the group");
  const frames = await told(async () => applied(await propose(turn, { op: "move_bot", bot: "Bot Norte", group: "none" })));
  expect((await nodesOfMark(frames)).flat()).toContain(`bot:${bot}`);
}, 90_000);

it("tells nothing again of what was undone meanwhile, nor to a screen just opened", async () => {
  const person = await personKey(server.cookieFor([]));
  await ok(owner, "PUT", `/api/bots/${till}/access`, { everyone: "none", people: { [person]: "chat" } });
  const turn = await turnOf(owner, "take them off and back");
  let requestId = "";
  const frames = await told(async () => {
    const answer = await turn.change({ op: "set_bot_audience", bot: till, people: [{ id: person, level: "none" }] });
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    requestId = answer.body.requestId;
  }, () => ok(owner, "POST", `/api/threads/${turn.threadId}/undo`, { requestId }));
  expect(frames).toEqual([]);
  const opened = server.stream(owner);
  await opened.waitFor(({ event }) => event === "hello");
  await ok(owner, "POST", "/api/studio/apply", { operations: [pause(true)] });
  await opened.waitFor(({ event }) => event === "studio");
  expect(marked(opened)).toEqual([]);
  opened.close();
  await ok(owner, "POST", "/api/studio/apply", { operations: [pause(false)] });
}, 90_000);
