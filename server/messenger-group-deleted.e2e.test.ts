// What a member deletes after the bot read it does not reach the model again, on a real server with a fake engine and the
// simulated service (spec 2026-12-27-96, section 5).
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 90_000, interval: 150 };
const GROUP = { id: "group-1", kind: "group", name: "Harbour crew" }, EVE = { id: "eve-1", name: "Eve" };
const SECRET = "zanzibar-551199", REMOVED = "[Removed: whoever wrote it deleted it.]";
let folder: string, server: IdentityServer, owner: string, channel: string;

const ok = async (method: string, path: string, body?: unknown) => {
  const answer = (await server.answer(method, path, owner, {}, body)) as { status: number; body: any };
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };
const write = (news: object) => { const id = randomUUID(); appendFileSync(join(folder, "in.jsonl"), `${JSON.stringify({ channel, news: { id, at: Date.now(), conversation: GROUP, from: EVE, ...news } })}\n`); return id; };
const prompted = () => { try { return readFileSync(server.dumpPath, "utf8"); } catch { return ""; } };
const turnOf = async (words: string) => {
  await vi.waitFor(() => { expect(prompted(), server.output().slice(-2_500)).toContain(words); }, WAIT);
  return prompted();
};
const answered = (times: number) => vi.waitFor(() => { expect(readFileSync(join(folder, "out.jsonl"), "utf8").trim().split("\n").length).toBeGreaterThanOrEqual(times); }, WAIT);

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-group-deleted-"));
  server = await startIdentityServer({ NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, FAKE_CLAUDE_VERSION: "2.1.284" }, { features: { singleLine: true } });
  owner = server.ownerCookie();
  const bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot.id;
  await studio({ op: "add_channel", kind: "simulated", name: "Front", place: { at: "company" }, bot: { bot } });
  const made = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!;
  channel = made.id;
  await studio({ op: "change_link", channel, revision: made.revision, link: made.links[0].id, permissions: ["reply-direct", "groups"] });
  await ok("POST", `/api/messengers/${channel}/connect`, { revision: (await ok("GET", `/api/messengers/${channel}`)).revision, fields: {} });
  await vi.waitFor(async () => { expect(await ok("GET", `/api/messengers/${channel}`)).toMatchObject({ state: "on" }); }, WAIT);
  write({ is: "joined", bot: true });
  const group = async () => ((await ok("GET", `/api/messengers/${channel}`)) as Any).groups[0] as Any;
  await vi.waitFor(async () => { expect(await group()).toMatchObject({ state: "pending" }); }, WAIT);
  const { id, revision } = await group();
  await studio({ op: "activate_messenger_group", group: id, revision, mode: "called", bots: [bot], tools: [] });
}, 240_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

it("takes what was deleted out of the line, and makes the next turn read the line as it now is", async () => {
  const first = write({ is: "message", text: `the code is ${SECRET}`, mentioned: true });
  await turnOf(SECRET);
  await answered(1);
  write({ is: "delete", of: first });
  // Dealt with before the next one asks: it is taken in the order it came.
  write({ is: "message", text: "what did I just say", mentioned: true });
  const second = await turnOf("what did I just say");
  expect(second).not.toContain(SECRET);
  expect(second, "the line was read again, with the cut in it").toContain(REMOVED);
}, 240_000);
