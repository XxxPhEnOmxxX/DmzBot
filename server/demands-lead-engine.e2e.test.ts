// When the AI of a group's leader is at its limit, on the real server with fake engines (2026-12-27-81): what the group was
// asked is never read by the backup AI, which keeps tools of its own, and the group's own rule gives it out.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { openDemands } from "./demands/store.ts";
import { openRuntimeStore } from "./runtime/store.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-lead-engine-")), limited = join(folder, "limited.json"), claude = join(folder, "claude.jsonl"), codex = join(folder, "codex");
const WORDS = ["Marmelada", "Tangerina"] as const, ASKED = "say who in your group does this";
let server: IdentityServer, owner: string, ana: string, lead: string, kiwi: string, unit: string;

const ok = async (cookie: string, method: string, path: string, body?: unknown): Promise<any> => { const { status, body: said } = await server.answer(method, path, cookie, {}, body); expect(status, `${method} ${path}: ${JSON.stringify(said)}`).toBeLessThan(300); return said; };
const until = <T>(look: () => T | Promise<T>) => vi.waitFor(look, { timeout: 30_000, interval: 150 });
const claudeRead = () => (existsSync(claude) ? readFileSync(claude, "utf8") : "");
/** Every turn the backup was given, by any of its processes. */
const codexTurns = (): string => readdirSync(folder).filter((name) => name.startsWith("codex.") && name.endsWith(".json")).map((name) => { try { return JSON.stringify((JSON.parse(readFileSync(join(folder, name), "utf8")).calls as { method: string }[]).filter(({ method }) => method === "turn/start")); } catch { return ""; } }).join("\n");
type Run = { status: string; assignee: { botId: string } };
const runs = (): Run[] => { const db = new DatabaseSync(join(dirname(server.dumpPath), "runtime.db"), { readOnly: true }); try { return (db.prepare("SELECT json FROM assignments ORDER BY rowid").all() as { json: string }[]).map(({ json }) => JSON.parse(json) as Run); } finally { db.close(); } };

beforeAll(async () => {
  const here = (name: string) => join(process.cwd(), "server", "testing", name);
  const wrapper = join(folder, "codex-per-process.mjs");
  writeFileSync(wrapper, ["#!/usr/bin/env node", `process.env.FAKE_CODEX_DUMP = ${JSON.stringify(codex)} + "." + process.pid + ".json";`, `await import(${JSON.stringify(pathToFileURL(here("fake-codex-app-server.ts")).href)});`].join("\n"), { mode: 0o755 });
  server = await startIdentityServer({}, {
    features: { singleLine: true },
    instances: {
      claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: here("fake-claude-cli.ts") }, environment: { FAKE_CLAUDE_LIMITED_FILE: limited, FAKE_CLAUDE_PROMPTS: claude, FAKE_CLAUDE_TOOL_CALLS: "[]" } },
      codex: { driver: "codex", config: { cli: wrapper }, environment: { FAKE_CODEX_DUMP_TURNS_ONLY: "1" } },
    },
  });
  owner = server.ownerCookie();
  ana = server.cookieFor([]);
  const backup = await until(async () => { const model = (await ok(owner, "GET", "/api/instances")).instances.find(({ instanceId }: { instanceId: string }) => instanceId === "codex")?.models.default; expect(model).toBeTruthy(); return { instanceId: "codex", model }; });
  [lead, kiwi] = await Promise.all(["Lead", "Kiwi"].map(async (name) => (await ok(owner, "POST", "/api/bots", { name, visibility: "everyone" })).bot.id as string)) as [string, string];
  unit = (await ok(owner, "POST", "/api/org/units", { name: "Sales" })).unit.id;
  const idOf = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person.id as string;
  for (const [cookie, role] of [[owner, "responsible"], [ana, "member"]] as const) await ok(owner, "PUT", `/api/org/units/${unit}/people/${await idOf(cookie)}`, { role });
  for (const bot of [lead, kiwi]) await ok(owner, "PUT", `/api/bots/${bot}/unit`, { unitId: unit });
  await ok(owner, "PUT", `/api/org/units/${unit}/coordinator`, { botId: lead });
  await ok(owner, "PATCH", `/api/bots/${lead}`, { fallback: [backup] });
}, 240_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(folder); } });

it("never gives what the group was asked to the leader's backup AI, met at the limit or known before, and the group's rule gives it out", async () => {
  writeFileSync(limited, JSON.stringify({ status: "rejected", rateLimitType: "five_hour", resetsAt: Math.floor(Date.now() / 1_000) + 3_600 }));
  const made: string[] = [], stopped = async (count: number) => until(() => {
    const ended = runs().filter(({ assignee, status }) => assignee.botId === lead && status === "failed");
    expect(ended.length, `turns of the leader the limit ended: ${JSON.stringify(runs())}`).toBe(count);
  });
  // The first meets the limit in its turn; by the second the server knows of it and starts none on that AI.
  for (const [at, word] of WORDS.entries()) {
    made.push((await ok(ana, "POST", "/api/demands", { title: `Order ${word}`, unit })).demand.id);
    await stopped(at + 1);
  }
  expect(claudeRead(), "the leader was asked").toContain(WORDS[0]);

  // The backup does work: what a person writes to the same bot goes on there.
  const { task } = await ok(owner, "POST", `/api/bots/${lead}/tasks`, { title: "Ordinary" });
  await ok(owner, "POST", `/api/bots/${lead}/messages`, { text: "ORDINARY-REQUEST", threadId: task.threadId });
  await until(() => { expect(codexTurns()).toContain("ORDINARY-REQUEST"); });
  for (const word of WORDS) expect(codexTurns()).not.toContain(word);
  expect(codexTurns()).not.toContain(ASKED);

  rmSync(limited);
  await server.restart((dataDir) => {
    const runtime = openRuntimeStore(join(dataDir, "runtime.db"));
    try {
      const demands = openDemands(runtime);
      for (const id of made) {
        const { version, status, owner: has } = demands.get(id)!;
        expect({ status, has }, "nobody has it yet").toEqual({ status: "unassigned", has: null });
        demands.update(id, version, { nextCheckAt: Date.now() - 1 }, { kind: "updated", at: Date.now(), by: { kind: "server" } });
      }
    } finally { runtime.close(); }
  });
  // By load: one each, the leader being of the group too.
  await until(async () => {
    const [open, closed] = await Promise.all(["", "?closed=1"].map((which) => ok(owner, "GET", `/api/org/units/${unit}/demands${which}`)));
    const given = [...open.demands, ...closed.demands] as { id: string; owner: { id: string } | null }[];
    expect(made.map((id) => given.find((one) => one.id === id)?.owner?.id).sort()).toEqual([lead, kiwi].sort());
  });
  for (const word of WORDS) expect(codexTurns()).not.toContain(word);
}, 400_000);
