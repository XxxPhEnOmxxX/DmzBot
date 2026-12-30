// The one automatic retry of a failed turn, when a coordinator looks after the bot, acts for whoever asked: with their
// permissions and what they say about themselves (the vault and apps read the same person of the turn) (2026-12-17-47).
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-own-chief-retry-"));
const dump = join(folder, "spawn.json");
// One dump per process: a later launch (the DmzBot's report, a coordinator's turn) never overwrites the one a test looks for.
const dumps = () => readdirSync(folder).filter((name) => name.startsWith("spawn.json.")).map((name) => join(folder, name))
  .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).map((file) => readFileSync(file, "utf8"));
const clearDumps = () => { for (const name of readdirSync(folder)) if (name.startsWith("spawn.json.")) rmSync(join(folder, name), { force: true }); };
const latest = () => dumps().at(-1) ?? "";
const withText = (...words: string[]) => dumps().findLast((raw) => words.every((word) => raw.includes(word))) ?? "";
const failNext = join(folder, "fail-next");
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };
type Row = { role: string; text?: string };

let server: IdentityServer;
let owner: string, bia: string, bot: { id: string; threadId: string };
/** A group holding these bots, with the first as its coordinator (ADR 0033). */
async function coordinate(lead: { id: string }, others: Array<{ id: string }>) {
  const asOwner = async (method: string, path: string, body?: unknown) => {
    const answered = await server.answer(method, path, owner, {}, body);
    expect(answered.status, `${method} ${path}: ${JSON.stringify(answered.body)}`).toBeLessThan(300);
    return answered.body as { unit: { id: string }; person: { id: string } };
  };
  const unit = (await asOwner("POST", "/api/org/units", { name: "Ledger team" })).unit.id;
  await asOwner("PUT", `/api/org/units/${unit}/people/${(await asOwner("GET", "/api/identity/me")).person.id}`, { role: "responsible" });
  for (const one of [lead, ...others]) await asOwner("PUT", `/api/bots/${one.id}/unit`, { unitId: unit });
  await asOwner("PUT", `/api/org/units/${unit}/coordinator`, { botId: lead.id });
}
const rows = async (who: string, threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages`, who)).body.messages as Row[];
const retried = (lines: Row[]) => lines.filter((row) => row.text?.startsWith("[From DmzBot · retry"));
const ok = (answered: { status: number; body: unknown }) => expect(answered.status, JSON.stringify(answered.body)).toBeLessThan(300);

beforeAll(async () => {
  // Only the bots' own model counts, not a side job's. The first turn after `failNext` fails; the next one, the retry, stays running, so the test can act from inside it.
  const wrapper = join(folder, "claude-scripted.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    'import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";',
    `const left = ${JSON.stringify(failNext)}, turn = process.argv.includes(${JSON.stringify(MODEL.model)}), fails = turn && existsSync(left);`,
    'if (fails) { const more = Number(readFileSync(left, "utf8")) - 1; if (more > 0) writeFileSync(left, String(more)); else rmSync(left); }',
    `Object.assign(process.env, { FAKE_CLAUDE_DUMP: ${JSON.stringify(dump)} + "." + process.pid, FAKE_CLAUDE_MODE: fails ? "api-error" : "hang", FAKE_CLAUDE_EXIT_AFTER_TURN: fails ? "1" : "", FAKE_CLAUDE_API_ERROR: "the ledger tool crashed" });`,
    `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
  ].join("\n"), { mode: 0o700 });
  server = await startIdentityServer();
  owner = server.ownerCookie();
  bia = server.cookieFor([]);
  ok(await server.answer("PATCH", "/api/instances/claude", owner, {}, { cli: wrapper }));
  const make = async (name: string, model = MODEL.model) => (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, modelSelection: { ...MODEL, model } }, "automations"))).body.bot as { id: string; threadId: string };
  bot = await make("Ledger");
  // Another model, so the script below fails the Ledger's runs and never the coordinator's.
  const boss = await make("Boss", "claude-opus-5-5");
  await coordinate(boss, [bot]);
  for (const one of [bot, boss]) ok(await server.answer("PUT", `/api/bots/${one.id}/access`, owner, {}, { everyone: "chat", people: {} }));
  ok(await server.answer("PUT", "/api/me", owner, {}, { aboutMe: "ABOUT-OWNER I close the month." }));
}, 150_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

describe("the automatic retry under a coordinator", () => {
  it("acts for the person who asked", async () => {
    clearDumps();
    writeFileSync(failNext, "1");
    ok(await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { text: "OWNER-ASK ledger question", threadId: bot.threadId }));
    let raw = "";
    await vi.waitFor(() => {
      raw = withText("DmzBot · retry", "DMZ_COMMS_TOKEN");
      expect(raw).toContain("DmzBot · retry");
      expect(raw).toContain("DMZ_COMMS_TOKEN");
    }, { timeout: 60_000, interval: 300 });
    expect(retried(await rows(owner, bot.threadId))).toHaveLength(1);
    expect(raw, "about me").toContain("ABOUT-OWNER");
    const env = (JSON.parse(raw) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env;
    const made = await server.answer("POST", "/api/internal/trigger-requests", undefined, { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}` }, {
      fromBotId: bot.id, fromThreadId: bot.threadId, action: "create", kind: "schedule",
      routine: { name: "Month close", instructions: "Close it.", runOn: "computer", durationMinutes: 30, schedule: { type: "interval", everyMinutes: 60 } },
    });
    expect(made.status, `permissions: ${JSON.stringify(made.body)}`).toBeLessThan(300);
    ok(await server.answer("POST", `/api/bots/${bot.id}/interrupt`, owner, {}, { threadId: bot.threadId }));
  }, 150_000);

  it("acts for them too when the coordinator, woken by the notice, runs it again", async () => {
    const task = ((await server.answer("POST", `/api/bots/${bot.id}/tasks`, owner)).body.task as { threadId: string }).threadId;
    const read = latest;
    const tokenOf = (raw: string) => (JSON.parse(raw) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const asBot = (token: string, path: string, body: object) => server.answer("POST", path, undefined, { authorization: `Bearer ${token}` }, body);
    clearDumps();
    writeFileSync(failNext, "99");
    ok(await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { text: "OWNER-AGAIN ledger question", threadId: task }));
    let chiefs = "";
    await vi.waitFor(() => {
      chiefs = withText("already retried this run once", "DMZ_COMMS_TOKEN");
      expect(chiefs).toContain("already retried this run once");
      expect(chiefs).toContain("DMZ_COMMS_TOKEN");
    }, { timeout: 60_000, interval: 300 });
    const boss = ((await server.answer("GET", "/api/bots", owner)).body.bots as Array<{ name: string; id: string; tasks: Array<{ threadId: string }> }>).find((one) => one.name === "Boss")!;
    let notices = "";
    for (const one of boss.tasks) if (JSON.stringify(await rows(owner, one.threadId)).includes("OWNER-AGAIN")) notices = one.threadId;
    rmSync(failNext, { force: true });
    clearDumps();
    const sent = await asBot(tokenOf(chiefs), "/api/internal/retry-thread", { fromBotId: boss.id, fromThreadId: notices, toBotId: bot.id, toThreadId: task, note: "NOTE-FROM-CHIEF" });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    let again = "";
    await vi.waitFor(() => { again = read(); expect(again).toContain("DMZ_COMMS_TOKEN"); }, { timeout: 30_000, interval: 300 });
    expect(again).not.toContain("NOTE-FROM-CHIEF");
    expect(again, "about me").toContain("ABOUT-OWNER");
    // The token of the launch that stays: a session that cannot be reopened is started again with a new one.
    await vi.waitFor(async () => {
      const made = await asBot(tokenOf(read()), "/api/internal/trigger-requests", {
        fromBotId: bot.id, fromThreadId: task, action: "create", kind: "schedule",
        routine: { name: "Quarter close", instructions: "Close the quarter.", runOn: "computer", durationMinutes: 30, schedule: { type: "interval", everyMinutes: 60 } },
      });
      expect(made.status, `permissions: ${JSON.stringify(made.body)}`).toBeLessThan(300);
    }, { timeout: 20_000, interval: 1_000 });
  }, 180_000);

  it("never acts for the owner when someone else asked", async () => {
    const threadId = ((await server.answer("POST", `/api/bots/${bot.id}/tasks`, bia)).body.task as { threadId: string }).threadId;
    clearDumps();
    writeFileSync(failNext, "1");
    ok(await server.answer("POST", `/api/bots/${bot.id}/messages`, bia, {}, { text: "BIA-ASK ledger question", threadId }));
    await vi.waitFor(async () => expect((await server.answer("GET", "/api/notifications", bia)).body.notifications).not.toEqual([]), { timeout: 40_000 });
    await new Promise((done) => setTimeout(done, 2_000));
    expect(retried(await rows(bia, threadId))).toEqual([]);
    const raw = dumps().join("\n");
    for (const hers of ["ABOUT-OWNER"]) expect(raw).not.toContain(hers);
  }, 120_000);
});
