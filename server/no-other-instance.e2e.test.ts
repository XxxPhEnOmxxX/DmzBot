// One installation does not talk to another (2026-12-25-04, ADR 0029): a list of teammates on other servers left on disk
// by an earlier version is read by nobody. The bot's API, a way in for programs, keeps answering.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { withOnly } from "./testing/bot-with-everything.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Bot = { id: string; threadId: string };
type Dump = { prompt: unknown; mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } };

const ID = "11111111-2222-4333-8444-555555555555";
const dir = mkdtempSync(join(tmpdir(), "dmz-no-other-instance-"));
const gate = join(dir, "finish");
const reached: string[] = [];
let other: Server;
let server: IdentityServer;
let owner: string;
let bot: Bot;

beforeAll(async () => {
  other = createServer((req, res) => {
    reached.push(`${req.method} ${req.url}`);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ thread: "t-1", reply: "done" }));
  });
  await new Promise<void>((ready) => other.listen(0, "127.0.0.1", ready));
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_VERSION: "2.1.284" });
  owner = server.ownerCookie();
  const wrapper = join(dir, "claude-per-process.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(join(dir, "spawn.json"))} + "." + process.pid;`,
    `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
  ].join("\n"), { mode: 0o700 });
  expect((await server.answer("PATCH", "/api/instances/claude", owner, {}, { cli: wrapper })).status).toBeLessThan(300);
  const made = await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Intake" }, "teamwork"));
  expect(made.status).toBeLessThan(300);
  bot = made.body.bot as Bot;
  await server.restart((dataDir) => {
    mkdirSync(dataDir, { recursive: true });
    const address = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    writeFileSync(join(dataDir, "remote-teammates.json"), JSON.stringify({
      version: 1, teammates: [{ id: ID, name: "Faraway", base: address, botId: "b1", key: "bak_fixturekeyfixturekey", createdAt: 1 }],
    }), { mode: 0o600 });
  });
}, 180_000);
afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); other?.close(); rmSync(dir, { recursive: true, force: true }); });

it("neither lists nor reaches a teammate on another installation", async () => {
  rmSync(gate, { force: true });
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { threadId: bot.threadId, text: "Who is around?", sendId: "send-who-is-around-0001" })).status).toBeLessThan(300);
  let env: Record<string, string> | undefined;
  await vi.waitFor(() => {
    env = readdirSync(dir).filter((name) => name.startsWith("spawn.json.")).map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as Dump)
      .find((one) => JSON.stringify(one.prompt).includes("Who is around?"))?.mcpConfig.mcpServers.agents?.env;
    expect(env).toBeDefined();
  }, { timeout: 40_000, interval: 100 });
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(`${env!.DMZ_HARNESS_URL}${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${env!.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, text: await res.text() };
  };
  // The list has to answer: a refusal would satisfy every absence below.
  const listed = await call("/api/internal/agents");
  expect(listed.status, listed.text).toBe(200);
  expect(listed.text).not.toMatch(/remote-|Faraway/);
  for (const target of [`remote-${ID}`, "Faraway"]) {
    const handed = await call("/api/internal/coordinate-bots", { botIds: [target], message: `FOR-${target}` });
    expect(handed.text, target).not.toContain('"outcome":"queued"');
  }
  writeFileSync(gate, "");
  expect(reached).toEqual([]);
}, 120_000);

it("has no route to save or list one", async () => {
  for (const method of ["GET", "POST"]) {
    const answer = await server.answer(method, "/api/remote-teammates", owner, {}, method === "POST" ? { name: "x" } : undefined);
    expect([answer.status, answer.body.code], method).toEqual([403, "route_undeclared"]);
  }
});
