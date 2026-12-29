// A bot that a bot creates (2026-12-27-89), on a real server with a fake engine that holds its turn open: it is born with
// what was asked that the turn's person may connect, never a computer, and the answer says what it lacks.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; defaultBot?: unknown; connections?: string[] };

describe("a bot creating a bot with connections", () => {
  let server: IdentityServer;
  let owner: string;
  let env: Record<string, string>, chief: string;
  const dir = mkdtempSync(join(tmpdir(), "dmz-born-connections-"));
  const gate = join(dir, "finish");
  const dump = join(dir, "spawn.json");
  // Only a dump with its final name: one still being written is spawn.json.<pid>.<pid>.tmp.
  const dumps = () => readdirSync(dir).filter((name) => /^spawn\.json\.\d+$/.test(name)).map((name) => join(dir, name))
    .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).map((file) => readFileSync(file, "utf8"));
  const ok = async (method: string, path: string, body: unknown = {}) => {
    const answer = await server.answer(method, path, owner, {}, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const bots = async () => (await ok("GET", "/api/bots")).bots as Bot[];
  const create = async (name: string, connections?: unknown, model?: string) => {
    const res = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/create-bot`, { method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ name, role: "Specialist", instructions: "Do the assigned work.", ...(connections === undefined ? {} : { connections }), ...(model === undefined ? {} : { model }) }) });
    return { status: res.status, body: (await res.json()) as { id?: string; connections?: string[]; missing?: { item: string; because: string }[]; error?: string } };
  };

  beforeAll(async () => {
    server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
    owner = server.ownerCookie();
    const wrapper = join(dir, "claude-per-process.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    await ok("PATCH", "/api/instances/claude", { cli: wrapper });
    const own = (await bots()).find((bot) => bot.defaultBot)!;
    chief = own.id;
    const threadId = ((await ok("POST", `/api/bots/${chief}/tasks`, { title: "Make specialists" })) as { task: { threadId: string } }).task.threadId;
    await ok("POST", `/api/bots/${chief}/messages`, { threadId, text: "Make specialists", sendId: "send-born-connections-0001" });
    await vi.waitFor(() => {
      const raw = dumps().findLast((one) => one.includes("Make specialists"));
      expect(raw).toBeDefined();
      env = (JSON.parse(raw!) as { mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } }).mcpConfig.mcpServers.agents.env;
    }, { timeout: 40_000, interval: 100 });
  }, 240_000);
  afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

  it("gives what was asked and the person may give, never a computer, and says what is missing", async () => {
    const made = await create("Scout", ["pages", "computer"]);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.connections).toEqual(["pages"]);
    expect(made.body.missing?.map((one) => `${one.item}:${one.because}`)).toEqual(["computer:computer"]);
    expect((await bots()).find((bot) => bot.id === made.body.id)!.connections).toEqual(["pages"]);
    expect(((await ok("GET", `/api/bots/${made.body.id}/connection-requests/computer`)) as { state: string }).state).toBeTruthy();
  });

  it("gives nothing when nothing is asked, and refuses what is not a connection", async () => {
    const bare = await create("Bare");
    expect([bare.status, bare.body.connections, bare.body.missing]).toEqual([201, [], []]);
    expect((await create("Wrong", ["everything"])).status).toBe(400);
  });

  it("takes a bot model: its connections are asked for, and the app it expects is missing, not given", async () => {
    const made = await create("Poster", undefined, "social");
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.connections).toContain("pages");
    expect(made.body.missing?.map((one) => `${one.item}:${one.because}`)).toContain("mcp:postiz:resource");
    expect((await create("Mine", undefined, "personal")).status).toBe(400);
    let saved = "";
    await server.restart((dataDir) => { saved = readFileSync(join(dataDir, "connection-requests.json"), "utf8"); });
    expect((JSON.parse(saved) as { requests: unknown[] }).requests).toContainEqual(expect.objectContaining({ bot: made.body.id, item: "mcp:postiz", origin: "model", model: "social" }));
  });
});
