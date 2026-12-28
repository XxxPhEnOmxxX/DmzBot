// An automation whose words came through a messenger, on a real server with a fake engine and the simulated service: it
// runs without its author's administrative permissions until they confirm it on the web (ADR 0021, amendment 2026-12-27-84).
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createOrg } from "./identity/org.ts";
import { createMessengers } from "./identity/messengers.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 90_000, interval: 150 };
type Answer = { status: number; body: Record<string, any> };

describe("an automation set up through a messenger", () => {
  let folder: string, server: IdentityServer, ana: string, bot: { id: string; threadId: string }, channel: string;
  const at = (name: string) => join(folder, name);
  const writes = async (text: string) => {
    const news = { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "ana-phone", kind: "direct" }, from: { id: "ana-phone", name: "Ana" }, text };
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news })}\n`);
  };
  const web = async (text: string) => { expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { text, threadId: bot.threadId })).status).toBeLessThan(300); };
  const tokenNow = (): string => (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
  let token = "";
  /** Calls a route as a turn would: the one `during` is at, unless told. */
  const asTurn = async (path: string, body: object, as = token): Promise<Answer> => {
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: "POST", headers: { authorization: `Bearer ${as}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: answer.status, body: await answer.json() as Record<string, any> };
  };
  const over = async (as: string) => (await asTurn("mcp-servers", { action: "list" }, as)).status === 401;
  const trigger = (body: object) => asTurn("trigger-requests", { fromBotId: bot.id, fromThreadId: bot.threadId, ...body });
  const addServer = (name: string) => asTurn("mcp-servers", { action: "add", name, url: `https://${name}.example/mcp` });
  const readTools = () => asTurn("mcp-servers", { action: "tools", name: "none" });
  /** Does `work` as the turn that `start` begins and whose prompt holds `mark`, then lets it end. */
  const during = async (start: () => Promise<unknown>, mark: string, work: () => Promise<void>) => {
    rmSync(server.dumpPath, { force: true });
    await start();
    await vi.waitFor(async () => { expect(readFileSync(server.dumpPath, "utf8")).toContain(mark); expect(await over(tokenNow())).toBe(false); }, WAIT);
    const mine = token = tokenNow();
    try { await work(); } finally {
      writeFileSync(at("release"), "");
      await vi.waitFor(async () => { expect(await over(mine)).toBe(true); }, WAIT).finally(() => rmSync(at("release"), { force: true }));
    }
  };
  const later = () => ({ type: "once", at: new Date(Date.now() + 86_400_000).toISOString() });
  const mayWrite = async (id: string) => { expect((await server.answer("PUT", `/api/automations/${id}/mandate`, ana, {}, { classes: ["write"], native: "refused", outside: "refuse" })).status).toBe(200); };
  const routine = async (id: string) => ((await server.answer("GET", "/api/routines", ana)).body.routines as Array<{ id: string; updatedAt: number; unconfirmed?: true }>).find((one) => one.id === id)!;
  const run = (id: string) => async () => { expect((await server.answer("POST", `/api/routines/${id}/run`, ana)).status).toBeLessThan(300); };
  const confirm = (id: string, seen: number, who = ana) => server.answer("POST", `/api/automations/${id}/confirm`, who, {}, { seen });

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-auto-"));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    });
    server.ownerCookie();
    ana = server.cookieFor(["bots.create", "connectors.manage", "bots.manage", "bots.trust", "routines.create", "webhooks.create"]);
    bot = ((await server.answer("GET", "/api/bots", ana)).body.bots as Array<typeof bot & { defaultBot?: object }>).find((one) => one.defaultBot)!;
    await server.restart((dataDir) => server.database((db) => {
      const id = String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id), seal = readSeal(dataDir)!, row = randomUUID();
      const messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: () => null, ownBotOf: () => bot.id, gaps: () => ({}) });
      const made = messengers.add(id, { kind: "simulated", name: "Office", place: { at: "company" }, default: { own: true } });
      channel = messengers.change(id, made.id, made.revision, { on: true }).id;
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
        .run(row, "simulated", seal.refOf("simulated", "ana-phone"), id, sealSender(seal, "person", row, { id: "ana-phone" }), id, Date.now());
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("runs with the cut once its words are changed by the messenger, whatever its mandate, until its author confirms them", async () => {
    let id = "";
    await during(() => web("hold-make"), "hold-make", async () => {
      const made = await trigger({ action: "create", kind: "schedule", routine: { name: "Morning", instructions: "hold-first work", schedule: later() } });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(made.body.confirmationNote).toBeUndefined();
      id = made.body.result.resultId;
    });
    await mayWrite(id);
    expect((await routine(id)).unconfirmed, "asked for on the web").toBeUndefined();
    await during(run(id), "hold-first", async () => { expect((await addServer("before")).status).toBe(201); });

    await during(() => writes("hold-swap"), "hold-swap", async () => {
      expect((await addServer("direct")).status, "the messenger's own turn").toBe(403);
      expect(await trigger({ action: "update", triggerId: id, changes: { instructions: "hold-second work" } })).toMatchObject({ status: 201, body: { confirmationNote: expect.stringContaining("Automations") } });
      await during(async () => { expect((await trigger({ action: "run_now", triggerId: id })).status).toBe(201); }, "hold-second", async () => {
        expect(await addServer("swapped")).toMatchObject({ status: 403, body: { permission: "connectors.manage" } });
        expect((await readTools()).status, "reading what is administrative too").toBe(403);
      });
    });

    const changed = await routine(id);
    expect(changed.unconfirmed).toBe(true);
    expect((await confirm(id, changed.updatedAt - 1)).status, "not the words they saw").toBe(409);
    expect((await confirm(id, changed.updatedAt, server.cookieFor(["routines.create", "bots.manage"]))).status).toBeGreaterThanOrEqual(403);
    expect((await confirm(id, changed.updatedAt)).status).toBe(200);
    expect((await routine(id)).unconfirmed).toBeUndefined();
    await during(run(id), "hold-second", async () => { expect((await addServer("confirmed")).status).toBe(201); });
  }, 400_000);

  it("covers one made by the messenger, and a webhook", async () => {
    let id = "", hook = "";
    await during(() => writes("hold-new"), "hold-new", async () => {
      id = (await trigger({ action: "create", kind: "schedule", routine: { name: "Far", instructions: "hold-third work", schedule: later() } })).body.result.resultId;
      hook = (await trigger({ action: "create", kind: "webhook", webhook: { name: "Hook", instructions: "hold-hook work" } })).body.resultId;
    });
    await mayWrite(id);
    await mayWrite(hook);
    await during(run(id), "hold-third", async () => { expect((await readTools()).status).toBe(403); expect((await addServer("made")).status).toBe(403); });
    const test = async () => { expect((await server.answer("POST", `/api/webhooks/${hook}/test`, ana, {}, {})).status).toBeLessThan(300); };
    await during(test, "hold-hook", async () => { expect((await addServer("hook")).status).toBe(403); });
    const saved: Answer = await server.answer("PATCH", `/api/webhooks/${hook}`, ana, {}, { prompt: "hold-hook work, checked" });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.webhook.unconfirmed, "saved on the web").toBeUndefined();
    let written = "";
    await during(test, "checked", async () => {
      expect((await addServer("hook")).status).toBe(201);
      const { runs } = (await server.answer("GET", "/api/routines", ana)).body as { runs: Array<{ routineId: string; status: string; threadId?: string }> };
      const fromThreadId = runs.find((one) => one.routineId === hook && one.status === "running")?.threadId;
      const made = await trigger({ fromThreadId, action: "create", kind: "webhook", webhook: { name: "From an event", instructions: "What the event said" } });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      written = made.body.resultId;
    });
    const { webhooks } = (await server.answer("GET", "/api/webhooks", ana)).body as { webhooks: Array<{ id: string; unconfirmed?: true }> };
    expect(webhooks.find((one) => one.id === written)?.unconfirmed, "an outside event's turn wrote it").toBe(true);
  }, 400_000);

  it("keeps the cut when another AI takes over the run its own could not do", async () => {
    await server.restart((dataDir) => {
      const cli = (name: string) => fileURLToPath(new URL(`./testing/${name}`, import.meta.url)), config = JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8")) as Record<string, unknown>;
      writeFileSync(join(dataDir, "config.json"), JSON.stringify({ ...config, instances: {
        claude: { driver: "claudeAgent", config: { cli: cli("fake-claude-cli.ts") } },
        codex: { driver: "codex", displayName: "Limited", config: { cli: cli("fake-codex-app-server.ts") }, environment: { FAKE_CODEX_MODE: "usage-limit" } },
      } }));
    });
    const models: Record<string, string> = {};
    await vi.waitFor(async () => {
      const { instances } = (await server.answer("GET", "/api/instances", server.ownerCookie())).body as { instances: Array<{ instanceId: string; models: { default: string; options: unknown[] } }> };
      for (const { instanceId, models: { default: model, options } } of instances) if (options.length) models[instanceId] = model;
      expect(models).toMatchObject({ claude: expect.any(String), codex: expect.any(String) });
    }, WAIT);
    const backup = [{ instanceId: "claude", model: models.claude }];
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, ana, {}, { threadId: bot.threadId, modelSelection: backup[0], fallback: backup })).status).toBe(200);
    const made = await server.answer("POST", "/api/routines", ana, {}, { botId: bot.id, name: "Limited", prompt: "hold-fourth work", schedule: { type: "interval", everyMinutes: 1440, anchorAt: Date.now() + 86_400_000 }, modelSelection: { instanceId: "codex", model: models.codex } });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const { id } = made.body.routine as { id: string };
    await mayWrite(id);
    await during(() => writes("hold-other"), "hold-other", async () => { expect((await trigger({ action: "update", triggerId: id, changes: { instructions: "hold-fifth work" } })).status).toBe(201); });
    // Its own AI refuses the first run for its limit; from then on the other one takes them.
    await run(id)();
    await vi.waitFor(async () => {
      const { runs } = (await server.answer("GET", "/api/routines", ana)).body as { runs: Array<{ routineId: string; status: string }> };
      expect(runs.find((one) => one.routineId === id)?.status).toBe("failed");
    }, WAIT);
    await during(run(id), "hold-fifth", async () => { expect((await addServer("limited")).status).toBe(403); expect((await readTools()).status).toBe(403); });
    expect((await confirm(id, (await routine(id)).updatedAt)).status).toBe(200);
    await during(run(id), "hold-fifth", async () => { expect((await addServer("limited")).status).toBe(201); });
  }, 400_000);
});
