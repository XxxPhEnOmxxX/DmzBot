// What a bot changed, told to the screen of who asked (2026-12-27-91), on the real server in server mode.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type EventStreamReader, type IdentityServer } from "../testing/identity-server.ts";
import { studioToolBench } from "../testing/studio-tool.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-studio-marks-")), dump = join(folder, "spawn.json");
let server: IdentityServer, owner: string, other: string, till: string;
const { call, ok, turnOf } = studioToolBench(() => server, dump);
const pause = (paused: boolean) => ({ op: "pause", node: `bot:${till}`, paused });
const marked = (stream: EventStreamReader) => stream.events.filter(({ event }) => event === "studio-mark");

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie(); other = server.cookieFor(["org.manage"]);
  till = (await ok(owner, "POST", "/api/bots", { name: "Caixa Reservado" })).bot.id;
}, 120_000);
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
