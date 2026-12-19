// A restartable fixture home lets tests seed bots.json between boots: the sourceless pin shapes only exist on disk.
// Server mode: the owner is the signed-in person. The computers a pin can name there are the cloud one and the built-in browser.
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { freePortBlock } from "./testing/ports.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { readRegistry, writeRegistry } from "./testing/registry.ts";
import { fixtureApi, serverModeEnvironment, type FixtureApi } from "./testing/fixture-fetch.ts";
import { seedOwner, type FixtureOwner } from "./testing/server-fixture.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

describe("surface pin provenance against the real server", () => {
  let home = "";
  let data = "";
  let ui = "";
  let dumpFile = "";
  let finishFile = "";
  let inertBrowser = "";
  let output = "";
  let child: ChildProcess | null = null;
  let base = "";
  let boatServer: Server;
  let boatApi = "";
  let boatDown = false;

  // The owner is seeded once, at the first boot; the data folder keeps them for the next.
  let owner: FixtureOwner | null = null;
  // Each boot listens on a port of its own, so the proxy requests are rebuilt for it.
  let ownerApi: FixtureApi | null = null;
  const resetTurn = () => { rmSync(dumpFile, { force: true }); rmSync(finishFile, { force: true }); };
  const api = (method: string, path: string, body?: unknown) => ownerApi!(method, path, body);
  const apiOk = async (method: string, path: string, body?: unknown) => {
    const result = await api(method, path, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(400);
    return result.body;
  };
  async function until<T>(read: () => T | Promise<T>, accept: (value: T) => boolean): Promise<T> {
    const end = Date.now() + 20_000;
    for (;;) {
      const value = await read();
      if (accept(value)) return value;
      if (Date.now() >= end) throw new Error(`Fixture wait expired: ${JSON.stringify(value)}`);
      await new Promise(resolve => setTimeout(resolve, 40));
    }
  }
  const dump = (): Promise<any> => until((): any => {
    if (!existsSync(dumpFile)) return null;
    try { return JSON.parse(readFileSync(dumpFile, "utf8")); } catch { return null; }
  }, Boolean);
  const mountedComputer = (sent: any) => sent.mcpConfig.mcpServers.computer;
  const threadState = (botId: string, threadId: string) =>
    api("GET", "/api/bots?messages=0").then(({ body }) =>
      body.bots.find((bot: any) => bot.id === botId)?.tasks.find((task: any) => task.threadId === threadId));
  const busy = (botId: string, threadId: string) => until(() => threadState(botId, threadId), Boolean);
  const idle = (botId: string, threadId: string) => until(() => threadState(botId, threadId), task => !task?.busy);
  const savedTask = (botId: string, threadId: string) =>
    (readRegistry(data).bots as any[])
      .find((bot: any) => bot.id === botId)?.tasks.find((task: any) => task.threadId === threadId);
  const editSavedBot = (botId: string, edit: (bot: any) => void) => {
    const bots = readRegistry(data).bots as any[];
    edit(bots.find((bot: any) => bot.id === botId));
    writeRegistry(data, { bots });
  };

  async function start(withBrowser = false) {
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    output = "";
    const proc = spawn(process.execPath, [join(ROOT, "server/index.ts")], {
      cwd: ROOT, env: {
        PATH: dirname(process.execPath), ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        // The suite's shared compile cache (server/testing/setup.ts): each boot need not compile the server again.
        ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}),
        HOME: home, USERPROFILE: home, DMZ_DATA_DIR: data,
        APPDATA: join(home, "appdata"), LOCALAPPDATA: join(home, "localappdata"),
        TEMP: home, TMP: home, TMPDIR: home,
        DMZ_PORT: String(port), DMZ_WEBHOOK_PORT: String(port + 1), DMZ_STATIC_DIR: ui,
        DMZ_BOAT_API: boatApi, DMZ_USER_DATA: join(home, "user-data"), ...serverModeEnvironment(process.env),
        ...(withBrowser ? { DMZ_AGENT_BROWSER_PATH: inertBrowser, AGENT_BROWSER_EXECUTABLE_PATH: inertBrowser } : {}),
      }, stdio: ["ignore", "pipe", "pipe"],
    });
    child = proc;
    proc.stdout!.on("data", chunk => { output += chunk; });
    proc.stderr!.on("data", chunk => { output += chunk; });
    await until(async () => {
      if (proc.exitCode !== null) throw new Error(`server exited during boot:\n${output}`);
      try { return (await fetch(base + "/api/health")).ok; } catch { return false; }
    }, Boolean);
    owner ??= seedOwner(data, base);
    ownerApi = fixtureApi(base, { cookie: owner.auth.cookie });
    // Chief first makes the seeded bot its team's Chief, which answers a teammate's failed run with a Problems to look at
    // turn of its own on the same slow Claude: its dump would stand in for the turn under test. Stepped down, each dump
    // is the test's own. Only the first boot finds it a Chief.
    const seeded = (await apiOk("GET", "/api/bots?messages=0")).bots.find((bot: any) => bot.chiefOfStaff);
    if (seeded) await apiOk("PATCH", `/api/bots/${seeded.id}`, { chiefOfStaff: false });
  }
  async function stop() {
    if (!child) return;
    const proc = child;
    child = null;
    writeFileSync(finishFile, "finish");
    await waitForExit(proc, { signal: "SIGTERM" });
  }

  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "dmz-surface-pins-"));
    data = join(home, "data");
    ui = join(home, "static");
    dumpFile = join(home, "dump.json");
    finishFile = join(home, "finish");
    inertBrowser = join(home, "agent-browser");
    writeFileSync(inertBrowser, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    mkdirSync(data);
    mkdirSync(join(ui, "assets"), { recursive: true });
    writeFileSync(join(ui, "index.html"), "<title>Surface pins</title>");
    writeFileSync(join(ui, "assets", "test.css"), "body{}");
    boatServer = createServer(async (req, res) => {
      res.setHeader("content-type", "application/json");
      const path = new URL(req.url ?? "/", "http://box.fixture").pathname;
      if (boatDown && path.startsWith("/sandboxes")) { res.statusCode = 503; return res.end(JSON.stringify({ error: "Fixture Boat unavailable" })); }
      if (path === "/sandboxes") return res.end(JSON.stringify({ sandboxes: [] }));
      return res.end("{}");
    });
    await new Promise<void>(resolve => boatServer.listen(0, "127.0.0.1", resolve));
    boatApi = `http://127.0.0.1:${(boatServer.address() as { port: number }).port}`;
    writeFileSync(join(data, "config.json"), JSON.stringify({ instances: { claude: {
      driver: "claudeAgent", config: { cli: join(ROOT, "server/testing/fake-claude-cli.ts") },
      // The first computer call is what reaches the Boat, as with a real model.
      environment: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_DUMP: dumpFile, FAKE_CLAUDE_SLOW_FINISH_GATE: finishFile, FAKE_CLAUDE_USES_CLOUD_COMPUTER: "1" },
    }, teammate: {
      driver: "claudeAgent", config: { cli: join(ROOT, "server/testing/fake-claude-cli.ts") },
      environment: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_DUMP: join(home, "teammate-dump.json"), FAKE_CLAUDE_SLOW_FINISH_GATE: join(home, "teammate-finish"), FAKE_CLAUDE_USES_CLOUD_COMPUTER: "1" },
    } } }));
  });
  afterAll(async () => {
    await stop();
    if (boatServer) await new Promise<void>(resolve => boatServer.close(() => resolve()));
    if (home) await removeTempDir(home);
  });
  afterEach(async () => { await stop(); resetTurn(); boatDown = false; });

  it("marks a person's thread pin as theirs and clears provenance with the pin", async () => {
    await start();
    const { bot } = await apiOk("POST", "/api/bots", { name: "Pin Bot" });
    const { task } = await apiOk("POST", `/api/bots/${bot.id}/tasks`, {});
    await apiOk("PATCH", `/api/bots/${bot.id}/tasks/${task.threadId}`, { surface: "browser" });
    expect(savedTask(bot.id, task.threadId)).toMatchObject({ surface: "browser", surfaceSource: "user" });
    const personPin = await threadState(bot.id, task.threadId);
    expect(personPin).toMatchObject({ surface: "browser" });
    expect(personPin).not.toHaveProperty("surfaceAuto");
    await apiOk("PATCH", `/api/bots/${bot.id}/tasks/${task.threadId}`, { surface: null });
    const cleared = savedTask(bot.id, task.threadId)!;
    expect(cleared.surface).toBeUndefined();
    expect(cleared.surfaceSource).toBeUndefined();
    await apiOk("DELETE", `/api/bots/${bot.id}`);
    await stop();
  });

  it("still refuses to change a busy thread's surface", async () => {
    await start();
    const { bot } = await apiOk("POST", "/api/bots", { name: "Busy Pin Bot" });
    const { task } = await apiOk("POST", `/api/bots/${bot.id}/tasks`, {});
    resetTurn();
    await apiOk("POST", `/api/bots/${bot.id}/messages`, { text: "Work slowly.", threadId: task.threadId });
    await busy(bot.id, task.threadId);
    await dump();
    // A server-mode turn pins the built-in browser it mounted on its own: the refusal must leave that pin as it was.
    const pinned = savedTask(bot.id, task.threadId)?.surface;
    const refused = await api("PATCH", `/api/bots/${bot.id}/tasks/${task.threadId}`, { surface: "cloud" });
    expect(refused.status).toBe(409);
    expect(savedTask(bot.id, task.threadId)?.surface).toBe(pinned);
    writeFileSync(finishFile, "finish");
    await idle(bot.id, task.threadId);
    expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${task.threadId}`, { surface: "cloud" })).status).toBeLessThan(400);
    expect(savedTask(bot.id, task.threadId)).toMatchObject({ surface: "cloud", surfaceSource: "user" });
    await apiOk("DELETE", `/api/bots/${bot.id}`);
    await stop();
  });

  it("sweeps only conflicting auto pins when Works on is set, and nothing when it returns to Auto", async () => {
    await start();
    const { bot } = await apiOk("POST", "/api/bots", { name: "Sweep Bot" });
    const [autoMismatch, personMismatch, autoMatch] = (await Promise.all([
      apiOk("POST", `/api/bots/${bot.id}/tasks`, {}),
      apiOk("POST", `/api/bots/${bot.id}/tasks`, {}),
      apiOk("POST", `/api/bots/${bot.id}/tasks`, {}),
    ])).map(({ task }) => task);
    await apiOk("PATCH", `/api/bots/${bot.id}/tasks/${personMismatch.threadId}`, { surface: "browser" });
    await stop();
    editSavedBot(bot.id, saved => {
      Object.assign(saved.tasks.find((task: any) => task.threadId === autoMismatch.threadId), { surface: "browser", surfaceSource: "auto" });
      Object.assign(saved.tasks.find((task: any) => task.threadId === autoMatch.threadId), { surface: "cloud", surfaceSource: "auto" });
    });
    await start();
    expect(output).not.toContain("auto-pinned");
    expect(savedTask(bot.id, autoMismatch.threadId)?.surface).toBe("browser");
    await apiOk("PATCH", `/api/bots/${bot.id}`, { computer: "cloud" });
    expect(savedTask(bot.id, autoMismatch.threadId)?.surface).toBeUndefined();
    expect(savedTask(bot.id, personMismatch.threadId)).toMatchObject({ surface: "browser", surfaceSource: "user" });
    expect(savedTask(bot.id, autoMatch.threadId)?.surface).toBe("cloud");
    await apiOk("PATCH", `/api/bots/${bot.id}`, { computer: null });
    expect(savedTask(bot.id, personMismatch.threadId)).toMatchObject({ surface: "browser", surfaceSource: "user" });
    expect(savedTask(bot.id, autoMatch.threadId)?.surface).toBe("cloud");
    expect(savedTask(bot.id, autoMismatch.threadId)?.surface).toBeUndefined();
    await apiOk("DELETE", `/api/bots/${bot.id}`);
    await stop();
  });

  it("preserves pre-provenance user pins at boot and after Works on changes", async () => {
    await start();
    const { bot } = await apiOk("POST", "/api/bots", { name: "Repair Bot" });
    const { task } = await apiOk("POST", `/api/bots/${bot.id}/tasks`, {});
    await apiOk("PATCH", `/api/bots/${bot.id}/tasks/${task.threadId}`, { surface: "cloud" });
    await stop();
    editSavedBot(bot.id, saved => {
      saved.computer = "browser";
      const target = saved.tasks.find((entry: any) => entry.threadId === task.threadId);
      target.surface = "cloud";
      delete target.surfaceSource;
    });
    await start();
    expect(output).not.toContain("auto-pinned thread");
    expect(savedTask(bot.id, task.threadId)?.surface).toBe("cloud");
    expect(savedTask(bot.id, task.threadId)?.surfaceSource).toBeUndefined();
    const place = await apiOk("GET", `/api/bots/${bot.id}/computer?threadId=${task.threadId}`);
    expect(place.surface).toBe("cloud");
    // Works on moves to the pin's own place and then away from it: neither clears a pin with no source.
    await apiOk("PATCH", `/api/bots/${bot.id}`, { computer: "cloud" });
    await apiOk("PATCH", `/api/bots/${bot.id}`, { computer: "browser" });
    expect(savedTask(bot.id, task.threadId)?.surface).toBe("cloud");
    await stop();
    await start();
    expect(output).not.toContain("auto-pinned thread");
    expect(savedTask(bot.id, task.threadId)?.surface).toBe("cloud");
    await apiOk("DELETE", `/api/bots/${bot.id}`);
    await stop();
  }, 60_000);

  it("mounts the built-in browser in a person's thread and in a thread a teammate opened", async () => {
    await start(true);
    const { bot } = await apiOk("POST", "/api/bots", { name: "Delegated Browser Bot" });
    const [own, delegated] = (await Promise.all([
      apiOk("POST", `/api/bots/${bot.id}/tasks`, {}),
      apiOk("POST", `/api/bots/${bot.id}/tasks`, {}),
    ])).map(({ task }) => task);
    await stop();
    editSavedBot(bot.id, saved => {
      saved.browserProfile = "guest";
      saved.tasks.find((task: any) => task.threadId === delegated.threadId).openedBy = { botId: "coordinator", name: "Coordinator", kind: "work", at: Date.now() };
    });
    const turnIn = async (threadId: string) => {
      resetTurn();
      await apiOk("POST", `/api/bots/${bot.id}/messages`, { text: "Check the signed-in page.", threadId });
      const servers = (await dump()).mcpConfig.mcpServers;
      writeFileSync(finishFile, "finish");
      await idle(bot.id, threadId);
      return servers;
    };
    await start(true);
    const person = await turnIn(own.threadId);
    expect(person.browser).toBeDefined();
    expect(person.computer).toBeUndefined();
    const teammate = await turnIn(delegated.threadId);
    expect(teammate.browser).toBeDefined();
    expect(teammate.computer).toBeUndefined();
    await stop();
  }, 60_000);

  it("keeps a person's pin when Works on changes under it", async () => {
    await start();
    const { bot } = await apiOk("POST", "/api/bots", { name: "Person Pin Bot" });
    const { task } = await apiOk("POST", `/api/bots/${bot.id}/tasks`, {});
    await apiOk("PATCH", `/api/bots/${bot.id}/tasks/${task.threadId}`, { surface: "browser" });
    await stop();
    editSavedBot(bot.id, saved => { saved.computer = "cloud"; });
    await start();
    expect(output).not.toContain("auto-pinned thread");
    expect(savedTask(bot.id, task.threadId)).toMatchObject({ surface: "browser", surfaceSource: "user" });
    const place = await apiOk("GET", `/api/bots/${bot.id}/computer?threadId=${task.threadId}`);
    expect(place.surface).toBe("browser");
    await apiOk("DELETE", `/api/bots/${bot.id}`);
    await stop();
  });

  it("clears a select_computer pin to a cloud computer that fails, and keeps a person's pin", async () => {
    await start();
    const { bot } = await apiOk("POST", "/api/bots", { name: "Failed place bot" });
    const { task } = await apiOk("POST", `/api/bots/${bot.id}/tasks`, {});
    await apiOk("PUT", "/api/config", { box: { token: "box_fixture" } });
    const lastRow = async () => {
      const { messages } = await apiOk("GET", `/api/threads/${task.threadId}/messages?limit=30`);
      return String(messages.filter((message: any) => message.kind !== "digest").at(-1)?.tool?.name ?? "");
    };
    resetTurn();
    await apiOk("POST", `/api/bots/${bot.id}/messages`, { text: "Open Chrome on the cloud computer.", threadId: task.threadId });
    const sent = await dump();
    const token = sent.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const selected = await fetch(base + "/api/internal/computer/select", { method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ surface: "cloud" }) });
    expect(await selected.json()).toMatchObject({ status: "pending", surface: "cloud" });
    boatDown = true;
    writeFileSync(finishFile, "finish");
    await until(() => lastRow(), row => row.startsWith("error:"));
    await idle(bot.id, task.threadId);
    expect(await lastRow()).toBe("error: Cloud desktops can't start right now. It isn't anything you did. This conversation is back on Auto. Send your message again.");
    const cleared = savedTask(bot.id, task.threadId)!;
    expect(cleared.surface).toBeUndefined();
    expect(cleared.surfaceSource).toBeUndefined();
    resetTurn();
    await apiOk("POST", `/api/bots/${bot.id}/messages`, { text: "Carry on where you can.", threadId: task.threadId });
    const next = await dump();
    expect(mountedComputer(next)?.args ?? []).not.toContain("computer");
    writeFileSync(finishFile, "finish");
    await idle(bot.id, task.threadId);
    expect(await lastRow()).not.toMatch(/^error:/);

    await apiOk("PATCH", `/api/bots/${bot.id}/tasks/${task.threadId}`, { surface: "cloud" });
    resetTurn();
    await apiOk("POST", `/api/bots/${bot.id}/messages`, { text: "Use the cloud computer.", threadId: task.threadId });
    await until(() => lastRow(), row => row.startsWith("error:"));
    await idle(bot.id, task.threadId);
    expect(await lastRow()).toBe("error: Cloud desktops can't start right now. It isn't anything you did. Clear this conversation's place in the composer to continue.");
    expect(savedTask(bot.id, task.threadId)).toMatchObject({ surface: "cloud", surfaceSource: "user" });
    boatDown = false;
    await apiOk("DELETE", `/api/bots/${bot.id}`);
    await stop();
  });

  // N, kept and skipped on purpose: the relayed line is the guarded send of a service loopback caller (the Cloud's Slack worker),
  // which server mode refuses (404 server_mode, identity/route-permissions.ts:428). No server-path test proves the same
  // experience yet, so it is not deleted: it waits for the user's decision (see the ledger notes of group F).
  it.skip("never takes a relayed line's conversation for where the person writes, when select_computer continues its turn", async () => {
    await start();
    const { bot } = await apiOk("POST", "/api/bots", { name: "Relayed place bot" });
    // An Ask thread, as a Slack relay's guarded send expects.
    const { task } = await apiOk("POST", `/api/bots/${bot.id}/tasks`, { approvalMode: "ask" });
    await apiOk("PUT", "/api/config", { box: { token: "box_fixture" } });
    const lastRow = async () => {
      const { messages } = await apiOk("GET", `/api/threads/${task.threadId}/messages?limit=30`);
      return String(messages.filter((message: any) => message.kind !== "digest").at(-1)?.tool?.name ?? "");
    };
    resetTurn();
    await apiOk("POST", `/api/bots/${bot.id}/messages/guarded`, {
      threadId: task.threadId, sendId: randomUUID(), text: "Check the dashboard on the cloud computer.", expectedActiveLeafId: null,
    });
    const sent = await dump();
    const token = sent.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const selected = await fetch(base + "/api/internal/computer/select", { method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ surface: "cloud" }) });
    expect(await selected.json()).toMatchObject({ status: "pending", surface: "cloud" });
    boatDown = true;
    writeFileSync(finishFile, "finish");
    await until(() => lastRow(), row => row.startsWith("error:"));
    await idle(bot.id, task.threadId);
    expect(savedTask(bot.id, task.threadId)).not.toHaveProperty("askedAt");
    boatDown = false;
    await apiOk("DELETE", `/api/bots/${bot.id}`);
    await stop();
  });

  it("lets a teammate's hand-off move to the built-in browser only, and returns the result from there", async () => {
    // The teammate runs on its own fixture engine, so its turn waits on its own gate while the asker's turn ends.
    const teammateDump = join(home, "teammate-dump.json"), teammateFinish = join(home, "teammate-finish");
    rmSync(teammateDump, { force: true });
    rmSync(teammateFinish, { force: true });
    await start(true);
    const asker = (await apiOk("POST", "/api/bots", { name: "Asker" })).bot;
    const tester = (await apiOk("POST", "/api/bots", { name: "Tester" })).bot;
    await apiOk("PATCH", `/api/bots/${tester.id}`, { modelSelection: { ...tester.modelSelection, instanceId: "teammate" } });
    // The teammate works on a cloud computer, so moving it to the browser is a real switch.
    await apiOk("PUT", "/api/config", { box: { token: "box_fixture" } });
    await apiOk("PATCH", `/api/bots/${tester.id}`, { computer: "cloud" });
    await stop();
    // Both bots use the guest browser: the asker's own turn mounts it beside its computer too, and the fixture's inert
    // browser binary cannot prepare a saved profile in time.
    for (const id of [asker.id, tester.id]) editSavedBot(id, saved => { saved.browserProfile = "guest"; });
    await start(true);
    const { task: own } = await apiOk("POST", `/api/bots/${asker.id}/tasks`, {});
    resetTurn();
    await apiOk("POST", `/api/bots/${asker.id}/messages`, { text: "Ask Tester to check the site.", threadId: own.threadId });
    const askerToken = (await dump()).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const handed = await fetch(base + "/api/internal/coordinate-bots", { method: "POST",
      headers: { authorization: `Bearer ${askerToken}`, "content-type": "application/json" },
      body: JSON.stringify({ botIds: [tester.id], message: "Sign in to the shop and check the order page." }) });
    expect(handed.status).toBeLessThan(400);
    writeFileSync(finishFile, "finish");
    const teammateTurn = (): Promise<any> => until((): any => {
      if (!existsSync(teammateDump)) return null;
      try { return JSON.parse(readFileSync(teammateDump, "utf8")); } catch { return null; }
    }, Boolean);
    const token = (await teammateTurn()).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const select = (body?: unknown) => fetch(base + "/api/internal/computer/select", { method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const offered = await (await select()).json() as any;
    expect(offered).toMatchObject({ canSelect: true });
    expect(offered.options.map((option: any) => option.surface)).toEqual(["browser"]);
    const refused = await select({ surface: "cloud" });
    expect(refused.status).toBe(403);
    expect((await refused.json() as any).error).toMatch(/only to the built-in browser/);
    expect(await (await select({ surface: "browser" })).json()).toMatchObject({ status: "pending", surface: "browser" });
    const workThread = (await apiOk("GET", "/api/bots?messages=0")).bots.find((bot: any) => bot.id === tester.id)
      .tasks.find((task: any) => task.openedBy?.botId === asker.id).threadId as string;
    rmSync(teammateDump, { force: true });
    // Hold the asker's own turn that resumes with the result, to check it is not offered the hand-off's browser move.
    // Its first turn must have used up the finish gate before the gate is removed for the resumed turn.
    await idle(asker.id, own.threadId);
    rmSync(dumpFile, { force: true });
    rmSync(finishFile, { force: true });
    writeFileSync(teammateFinish, "finish");
    const moved = await teammateTurn();
    expect(JSON.stringify(moved.prompt)).toContain("Continue the handed-off request");
    expect(moved.mcpConfig.mcpServers.browser).toBeDefined();
    expect(savedTask(tester.id, workThread)).toMatchObject({ surface: "browser" });
    const resumedToken = (await dump()).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const resumedOffer = await (await fetch(base + "/api/internal/computer/select", {
      headers: { authorization: `Bearer ${resumedToken}` } })).json() as any;
    expect(resumedOffer.canSelect).not.toBe(true);
    writeFileSync(finishFile, "finish");
    // The asker hears back from the browser turn, never from the turn that only asked to move.
    const replies = async () => JSON.stringify((await apiOk("GET", `/api/threads/${own.threadId}/messages?limit=60`)).messages);
    // "reply to: ..." is the fixture engine's own answer from the browser turn, not the prompt that started it.
    expect(await until(replies, (text) => /reply to: [^"]*The computer selection is now the built-in browser/.test(text))).toBeTruthy();
    await idle(tester.id, workThread);
    await idle(asker.id, own.threadId);
    await stop();
  }, 60_000);
});
