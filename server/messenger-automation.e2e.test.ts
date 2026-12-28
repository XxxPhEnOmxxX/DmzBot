// An automation whose words came through a messenger, on a real server with a fake engine and the simulated service: it
// runs without its author's administrative permissions until they confirm it on the web (ADR 0021, amendment 2026-12-27-84).
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../shared/event-channel.ts";
import type { PackageDocument } from "../shared/package-format.ts";
import { writeShareFolder } from "../shared/share-folder.ts";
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

  it("covers an entry channel, a bot added from a folder and the way on after a limit, and undoing takes nothing back from it", async () => {
    const flow = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
    const edits = [{ channel: { name: "Far orders" } }, ...flow.nodes.map((add) => ({ add })), ...flow.links.map((link) => ({ link })), ...["north-team", "south-team"].map((slot) => ({ slot, to: { bots: [bot.id] } }))];
    const template = {
      format: "dmzbot.package", version: 2,
      package: {
        id: "far-helper", release: "1.0.0", name: "Far helper", tagline: "Helps.", summary: "Helps.", category: "Work", author: { name: "Fixture" }, license: "MIT", outcomes: ["Help."], setupMinutes: 2,
        requirements: { apps: [], capabilities: [] }, team: { name: "Seed" }, agents: [{ key: "helper", name: "Far helper", title: "Helps", appearance: { color: "green" }, skills: [] }],
        routines: [{ key: "round", name: "Brought round", prompt: "Do the round.", agent: "helper", runOn: "computer", durationMinutes: 30, schedule: { type: "daily", time: "09:00", weekdays: [1] }, enabledAfterInstall: false }],
      },
    } as unknown as PackageDocument;
    const { cwd } = JSON.parse(readFileSync(server.dumpPath, "utf8")) as { cwd: string }, brought = join(cwd, "far-helper");
    mkdirSync(brought, { recursive: true });
    for (const [name, content] of Object.entries(writeShareFolder(template, "bot"))) writeFileSync(join(brought, name), content);
    let id = "", undone = "";
    await during(() => writes(`hold-all add ${brought}`), "hold-all", async () => {
      expect(await asTurn("event-channel", { action: "change", edits })).toMatchObject({ status: 200, body: { text: expect.stringContaining("confirms it on the web") } });
      const added = await asTurn("share", { action: "import", path: brought });
      expect(added.status, JSON.stringify(added.body)).toBe(201);
      id = (await trigger({ action: "create", kind: "schedule", routine: { name: "Undone", instructions: "First words", schedule: later() } })).body.result.resultId;
      undone = (await trigger({ action: "update", triggerId: id, changes: { instructions: "Second words" } })).body.requestId;
    });
    const channels = async () => (await server.answer("GET", "/api/event-channels", ana)).body.channels as Array<{ id: string; name: string; revision: number; unconfirmed?: true }>;
    const made = (await channels()).find((one) => one.name === "Far orders")!;
    expect(made.unconfirmed).toBe(true);
    expect((await confirm(made.id, made.revision + 1)).status).toBe(409);
    expect((await confirm(made.id, made.revision)).status).toBe(200);
    expect((await channels()).find((one) => one.id === made.id)!.unconfirmed).toBeUndefined();

    expect((await server.answer("POST", `/api/threads/${bot.threadId}/undo`, ana, {}, { requestId: undone })).status).toBe(200);
    expect(await routine(id)).toMatchObject({ prompt: "First words", unconfirmed: true });

    const next = await server.answer("POST", "/api/limit-resets/continue", ana, {}, { botId: bot.id, threadId: bot.threadId });
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    const { routines } = (await server.answer("GET", "/api/routines", server.ownerCookie())).body as { routines: Array<{ name: string; unconfirmed?: true }> };
    expect(routines.find((one) => one.name === "Brought round")).toMatchObject({ unconfirmed: true });
    expect(await routine((next.body.routine as { id: string }).id)).toMatchObject({ unconfirmed: true });
  }, 400_000);

  /** Starts again with a second AI, whose limit ends then; or, with no `reset`, with that AI free of it. */
  const withLimit = (reset?: Date, change?: (dataDir: string) => void) => server.restart((dataDir) => {
    const cli = (name: string) => fileURLToPath(new URL(`./testing/${name}`, import.meta.url)), config = JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8")) as Record<string, unknown>;
    // Codex says a time alone for today, so what a run does then would follow the hour this test runs at: here it says the date.
    const says = reset && `${reset.toLocaleDateString("en-US", { month: "short" })} ${reset.getDate()}th, ${reset.getFullYear()} ${reset.getHours() % 12 || 12}:${String(reset.getMinutes()).padStart(2, "0")} ${reset.getHours() < 12 ? "AM" : "PM"}`;
    writeFileSync(join(dataDir, "config.json"), JSON.stringify({ ...config, instances: {
      claude: { driver: "claudeAgent", config: { cli: cli("fake-claude-cli.ts") } },
      codex: says ? { driver: "codex", displayName: "Limited", config: { cli: cli("fake-codex-app-server.ts") }, environment: { FAKE_CODEX_MODE: "usage-limit", FAKE_CODEX_LIMIT_RESET: says } }
        : { driver: "claudeAgent", displayName: "Limited", config: { cli: cli("fake-claude-cli.ts") } },
    } }));
    change?.(dataDir);
  });
  /** One of the limited AI's, whose words the messenger then changed to "hold-<mark> work"; its first run was refused. */
  const limited = async (mark: string, backup: boolean): Promise<string> => {
    const models: Record<string, string> = {};
    await vi.waitFor(async () => {
      const { instances } = (await server.answer("GET", "/api/instances", server.ownerCookie())).body as { instances: Array<{ instanceId: string; models: { default: string; options: unknown[] } }> };
      for (const { instanceId, models: { default: model, options } } of instances) if (options.length) models[instanceId] = model;
      expect(models).toMatchObject({ claude: expect.any(String), codex: expect.any(String) });
    }, WAIT);
    const claude = { instanceId: "claude", model: models.claude };
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, ana, {}, { threadId: bot.threadId, modelSelection: claude, fallback: backup ? [claude] : [] })).status).toBe(200);
    const made = await server.answer("POST", "/api/routines", ana, {}, { botId: bot.id, name: "Limited", prompt: "hold-fourth work", schedule: { type: "interval", everyMinutes: 1440, anchorAt: Date.now() + 86_400_000 }, modelSelection: { instanceId: "codex", model: models.codex } });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const { id } = made.body.routine as { id: string };
    await mayWrite(id);
    await during(() => writes(`hold-ask-${mark}`), `hold-ask-${mark}`, async () => { expect((await trigger({ action: "update", triggerId: id, changes: { instructions: `hold-${mark} work` } })).status).toBe(201); });
    await run(id)();
    return id;
  };
  const runOf = async (id: string) => ((await server.answer("GET", "/api/routines", ana)).body as { runs: Array<{ id: string; routineId: string; status: string; retryAt?: number }> }).runs.find((one) => one.routineId === id);
  const HOUR = 3_600_000;

  it("keeps the cut when another AI takes over the run its own could not do", async () => {
    await withLimit(new Date(Date.now() + 40 * 24 * HOUR));
    const id = await limited("fifth", true);
    // Its own AI refuses the first run for its limit; from then on the other one takes them.
    await vi.waitFor(async () => { expect((await runOf(id))?.status).toBe("failed"); }, WAIT);
    await during(run(id), "hold-fifth", async () => { expect((await addServer("limited")).status).toBe(403); expect((await readTools()).status).toBe(403); });
    expect((await confirm(id, (await routine(id)).updatedAt)).status).toBe(200);
    await during(run(id), "hold-fifth", async () => { expect((await addServer("limited")).status).toBe(201); });
  }, 400_000);

  it.each([
    ["", "sixth", false], [", with the words it already had when they were confirmed meanwhile", "seventh", true],
  ] as const)("keeps the cut on a run that waited for its AI's limit to end, also after a restart%s", async (_also, mark, confirmed) => {
    await withLimit(new Date(Date.now() + 6 * HOUR));
    const id = await limited(mark, false);
    await vi.waitFor(async () => { expect(await runOf(id)).toMatchObject({ status: "queued", retryAt: expect.any(Number) }); }, WAIT);
    const { id: waiting, retryAt } = (await runOf(id))!;
    expect(retryAt! - Date.now(), "at the end of the limit, not for ever").toBeLessThan(6 * HOUR + 2 * 60_000);
    if (confirmed) expect((await confirm(id, (await routine(id)).updatedAt)).status).toBe(200);
    expect((await routine(id)).unconfirmed).toBe(confirmed ? undefined : true);
    // The limit ended: the run is due as soon as the server is back.
    await during(() => withLimit(undefined, (dataDir) => {
      const file = join(dataDir, "routines.json"), saved = JSON.parse(readFileSync(file, "utf8")) as { runs: Array<{ id: string; retryAt?: number }> };
      saved.runs.find((one) => one.id === waiting)!.retryAt = Date.now();
      writeFileSync(file, JSON.stringify(saved));
    }), `hold-${mark}`, async () => {
      expect(await runOf(id)).toMatchObject({ id: waiting, status: "running" });
      expect(await addServer(`waited-${mark}`)).toMatchObject({ status: 403, body: { permission: "connectors.manage" } });
      expect((await readTools()).status).toBe(403);
    });
    await vi.waitFor(async () => { expect(await runOf(id)).toMatchObject({ id: waiting, status: "completed" }); }, WAIT);
    if (confirmed) await during(run(id), `hold-${mark}`, async () => { expect((await addServer(`waited-${mark}`)).status, "the next run").toBe(201); });
  }, 400_000);
});
