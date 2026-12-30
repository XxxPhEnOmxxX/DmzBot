// The tool `studio`, and the others that change the structure, by where the turn comes from (2026-12-27-91): nobody's
// changes nothing, work passed on only restricts, and a conversation that read content from outside waits for the yes.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { withOnly } from "../testing/bot-with-everything.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { studioToolBench } from "../testing/studio-tool.ts";

const KEY = randomBytes(32).toString("hex");
const folder = mkdtempSync(join(tmpdir(), "dmz-studio-origins-")), dump = join(folder, "spawn.json");
let server: IdentityServer, owner: string, till: string, helper: string;
const { ok, launched, turnOf, stateOf } = studioToolBench(() => server, dump);
const pause = (paused = true) => ({ op: "pause", node: `bot:${till}`, paused });
const changes = () => server.database((db) => (db.prepare("SELECT count(*) AS n FROM org_changes").get() as { n: number }).n);

beforeAll(async () => {
  server = await startIdentityServer({ DMZ_TEST_INTERNAL_CAPABILITY_KEY: KEY, FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  [till, helper] = [(await ok(owner, "POST", "/api/bots", { name: "Caixa" })).bot.id, (await ok(owner, "POST", "/api/bots", withOnly({ name: "Ajudante" }, "setup"))).bot.id];
  await ok(owner, "POST", "/api/mcp/servers", { name: "notas", command: process.execPath, args: ["--version"] });
  await ok(owner, "PUT", "/api/resource-grants/mcp/notas", { scope: "bots", bots: [till], groups: [] });
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

it("does nothing in a routine's run, and tells its responsible once", async () => {
  const bot = helper, routine = (await ok(owner, "POST", "/api/routines", { name: "CLOSING", prompt: "CLOSING time", botId: bot, enabled: true, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } })).routine.id;
  rmSync(dump, { force: true });
  await ok(owner, "POST", `/api/routines/${routine}/run`);
  const turn = await launched("CLOSING time"), before = changes();
  for (const answer of [await turn.look("caixa"), await turn.change(pause()), await turn.change(pause(false))]) expect(answer).toMatchObject({ status: 403, body: { code: "nobody" } });
  expect([await stateOf(owner, `bot:${till}`), changes()]).toEqual([undefined, before]);
  expect(JSON.stringify(await ok(owner, "GET", `/api/threads/${turn.threadId}/messages`))).not.toContain("studioRequest");
  await ok(owner, "POST", `/api/bots/${bot}/interrupt`, { threadId: turn.threadId });
  await expect.poll(async () => JSON.stringify(await ok(owner, "GET", "/api/inbox")).match(/CLOSING: \d+ action\(s\) refused/g)?.length ?? 0, { timeout: 30_000 }).toBe(1);
}, 90_000);

it("only restricts in work a bot passed on for the person", async () => {
  const first = await turnOf(owner, "ask the helper");
  rmSync(dump, { force: true });
  const handed = await first.internal("POST", "coordinate-bots", { botIds: [helper], message: "REST the till" });
  expect(handed.status, JSON.stringify(handed.body)).toBeLessThan(300);
  const passed = await launched("REST the till");
  expect((await passed.look("caixa")).status).toBe(200);
  expect(await passed.change(pause())).toMatchObject({ status: 201 });
  expect(await stateOf(owner, `bot:${till}`)).toBe("paused");
  expect(await passed.change(pause(false))).toMatchObject({ status: 403, body: { code: "own-turn" } });
  expect(await stateOf(owner, `bot:${till}`)).toBe("paused");
  await ok(owner, "POST", "/api/studio/apply", { operations: [pause(false)] });
}, 90_000);

it("waits for the yes in every tool that changes the structure once the conversation read content from outside", async () => {
  const turn = await turnOf(owner, "read the page and tidy up"), units = async () => (await ok(owner, "GET", "/api/org")).units.length as number;
  const grants = async () => JSON.stringify(await ok(owner, "GET", "/api/resource-grants"));
  const reach = (value: unknown) => turn.internal("POST", "app-settings", { action: "set", id: "bots.settings", bot: till, value });
  const plan = (name: string) => turn.internal("POST", "team-setup-requests", { plan: { reason: "Asked", org: [{ op: "create_group", name }] } });
  expect(await plan("Antes")).toMatchObject({ status: 201, body: { applied: true } });

  const door = (await server.answer("POST", "/api/testing/internal-capability", undefined, { "x-dmzbot-test-capability": KEY }, { botId: turn.botId, threadId: turn.threadId, kind: "mcp-door" })).body.token as string;
  expect((await server.answer("POST", "/api/internal/mcp-call", undefined, { authorization: `Bearer ${door}` }, { server: "crm", tool: "read_notes", arguments: {}, readOnlyHint: true })).status).toBe(200);

  const before = [await units(), await grants(), await stateOf(owner, `bot:${till}`), changes(), JSON.stringify((await ok(owner, "GET", "/api/bots")).bots.find((one: { id: string }) => one.id === till).name)];
  expect(await plan("Depois")).toMatchObject({ status: 201, body: { applied: false, state: "pending" } });
  expect(await reach({ name: "Outro" })).toMatchObject({ status: 409 });
  expect(await turn.internal("POST", "mcp-servers", { action: "withdraw", name: "notas", bots: ["all"] })).toMatchObject({ status: 409 });
  const asked = await turn.change(pause());
  expect(asked, JSON.stringify(asked.body)).toMatchObject({ status: 201, body: { applied: false, state: "pending" } });
  expect([await units(), await grants(), await stateOf(owner, `bot:${till}`), changes(), JSON.stringify((await ok(owner, "GET", "/api/bots")).bots.find((one: { id: string }) => one.id === till).name)]).toEqual(before);
  await ok(owner, "POST", `/api/threads/${turn.threadId}/respond`, { requestId: asked.body.requestId, behavior: "allow" });
  expect(await stateOf(owner, `bot:${till}`)).toBe("paused");
}, 90_000);
