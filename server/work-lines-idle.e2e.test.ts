// Sessions of work that nothing happens in, on a real server with a fake engine and the simulated messenger: a week later
// one ends, and what comes next opens another with the notes of its line and nothing of what was said (ADR 0034).
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { LineDetail, LineView } from "../shared/work-lines.ts";
import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 90_000, interval: 150 };
let folder: string, server: IdentityServer, owner: string, op: string, bot: string, channel: string;
const at = (name: string) => join(folder, name);
const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const writes = (from: string, text: string) => { appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: from, kind: "direct" }, from: { id: from, name: from }, text } })}\n`); };
const out = (to: string): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : []).map((line) => JSON.parse(line) as { conversation: string; text: string }).filter(({ conversation }) => conversation === to).map(({ text }) => text);
const answered = async (from: string, text: string) => { const had = out(from).length; writes(from, text); await vi.waitFor(() => { expect(out(from).length, server.output().slice(-2_000)).toBeGreaterThan(had); }, WAIT); };
const lines = async () => (await ok(op, "GET", `/api/bots/${bot}/lines`)).lines as LineView[];
const detail = async (line: string) => await ok(op, "GET", `/api/bots/${bot}/lines/${line}`) as LineDetail;
const contacts = async () => (await lines()).filter(({ origin }) => origin === "contact").map(({ id }) => id);
const outcomes = async (line: string) => (await detail(line)).sessions.map(({ outcome }) => outcome);
/** The server stops and is back that many hours after the test began. */
const back = async (hours: number) => { writeFileSync(at("hours"), String(hours)); await server.restart(); };
let hour = 0;
/** What the server does every hour. */
const hourOver = async () => { writeFileSync(at("hour-over"), String(++hour)); await new Promise((resolve) => setTimeout(resolve, 1_500)); };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-lines-idle-"));
  writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
  server = await startIdentityServer({
    NODE_OPTIONS: ["simulated-messenger-hooks.mjs", "later-hooks.mjs"].map((name) => `--import=${new URL(`./testing/${name}`, import.meta.url).href}`).join(" "),
    DMZ_TEST_SIMULATED_MESSENGER: folder, DMZ_TEST_LATER: folder, FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
  }, { features: { singleLine: true } });
  owner = server.ownerCookie(); op = server.cookieFor([]);
  bot = (await ok(owner, "POST", "/api/bots", { name: "Sales", visibility: "everyone" })).bot.id;
  const people = (await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[], { email } = (await ok(op, "GET", "/api/identity/me")).person;
  await ok(owner, "PUT", `/api/bots/${bot}/operators`, { operators: [`person:${people.find((one) => one.email === email)!.key}`] });
  await server.restart(() => server.database((db) => {
    const messengers = createMessengers(db, createOrg(db).read), by = String(db.prepare("SELECT id FROM people WHERE role = 'owner'").get()!.id);
    messengers.judgeWith({ bot: (id) => ({ name: id, owner: null, own: false }), ownBotOf: () => null, gaps: () => ({}) });
    const made = messengers.add(by, { kind: "simulated", name: "office", place: { at: "company" }, default: { bot } });
    messengers.changeLink(by, made.id, made.revision, messengers.linksOf(made.id)[0]!.id, { strangers: true, mandate: { classes: ["write"], native: "refused", outside: "wait" } });
    channel = messengers.change(by, made.id, made.revision + 1, { on: true }).id;
  }));
  owner = server.ownerCookie();
}, 240_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

let lia: string, rui: string;

it("ends the one that was quiet for a week, alone, and the next message opens another with the notes and not the thread", async () => {
  writes("lia", "hold-on LIA-SECRET plums");
  await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8")).toContain("LIA-SECRET"); }, WAIT);
  [lia] = await contacts() as [string];
  const thread = (await detail(lia)).sessions[0]!.thread, turn = JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
  const kept = await fetch(`http://127.0.0.1:${server.port()}/api/internal/memory`, {
    method: "POST", headers: { authorization: `Bearer ${turn.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ fromBotId: bot, fromThreadId: thread, scope: "thread", action: "append", text: "Buys on Fridays" }),
  });
  expect(kept.status, await kept.text()).toBeLessThan(300);
  writeFileSync(at("release"), "");
  await vi.waitFor(() => { expect(out("lia")).toHaveLength(1); }, WAIT);
  await answered("rui", "RUI-WORDS kiwis");
  rui = (await contacts()).find((id) => id !== lia)!;
  await ok(op, "POST", `/api/bots/${bot}/messages`, { text: "Hello from the operator", threadId: (await ok(op, "GET", "/api/bots")).bots.find(({ id }: { id: string }) => id === bot).threadId });

  await back(167); await hourOver();
  expect([await outcomes(lia), await outcomes(rui)], "not its time yet").toEqual([[null], [null]]);
  await back(169);
  await answered("rui", "still here");
  expect(await outcomes(lia), "nothing ends before the first hour").toEqual([null]);
  await hourOver();
  expect([await outcomes(lia), await outcomes(rui)]).toEqual([["done"], [null]]);
  for (const { id } of (await lines()).filter(({ origin }) => origin === "person")) expect(await outcomes(id), "a person's never ends").toEqual([null]);

  await answered("lia", "and the other one?");
  expect(await outcomes(lia), "the newest first").toEqual([null, "done"]);
  const told = readFileSync(server.dumpPath, "utf8");
  expect(told).toContain("and the other one?");
  expect(told).toContain("Earlier sessions of this line of work");
  expect(told).toContain("Buys on Fridays");
  expect(told).not.toContain("LIA-SECRET");
  expect((await detail(lia)).sessions[0]!.thread).not.toBe(thread);
}, 240_000);
