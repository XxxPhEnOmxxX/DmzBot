import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";

// The launcher reads as the seeded owner through the fixture's node:http request (server/testing/fixture-fetch.ts); a test
// that wants a slow read holds that request's body back.
const slowReads = vi.hoisted(() => ({ delayed: [] as string[] }));
vi.mock("node:http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:http")>();
  const request = ((...args: Parameters<typeof actual.request>) => {
    const req = actual.request(...args);
    const path = typeof args[0] === "object" && !(args[0] instanceof URL) ? String((args[0] as { path?: string }).path) : "";
    if (path === "/api/bots" || path.endsWith("/profile")) {
      slowReads.delayed.push(path);
      const end = req.end.bind(req) as (...rest: unknown[]) => typeof req;
      req.end = ((...rest: unknown[]) => { setTimeout(() => end(...rest), 1_100); return req; }) as typeof req.end;
    }
    return req;
  }) as typeof actual.request;
  return { ...actual, request, default: { ...actual, request } };
});

import {
  controlResultSucceeded,
  HELP,
  HELP_UI,
  launchVerificationServer,
  runControlDmz,
} from "../scripts/control-dmz.ts";
import { installedChrome, UI_MUTATING } from "../scripts/testing/control-dmz-ui.ts";
import { removeTempDir } from "./testing/cleanup.ts";

describe("control-dmz command mapping", () => {
  it("treats unhealthy doctor and non-settled waits as command failures", () => {
    expect(controlResultSucceeded("doctor", { ok: true })).toBe(true);
    expect(controlResultSucceeded("doctor", { ok: false })).toBe(false);
    expect(controlResultSucceeded("wait", { status: "settled" })).toBe(true);
    for (const status of ["failed", "stalled", "timed-out", "needs-user"]) {
      expect(controlResultSucceeded("wait", { status })).toBe(false);
    }
    expect(controlResultSucceeded("ui", { ok: true, status: "settled" })).toBe(true);
    expect(controlResultSucceeded("ui", { ok: false, status: "timed-out" })).toBe(false);
  });

  it("keeps every ui verb off discovery: the launch handle is required, whatever the environment says", async () => {
    const env = { DMZBOT_URL: "http://127.0.0.1:19999", DMZ_PORT: "19999" };
    const verbs = [...UI_MUTATING, "snapshot", "screenshot", "console", "wait-settle"];
    expect(UI_MUTATING).toEqual(new Set(["click", "type", "press", "flag", "eval"]));
    for (const verb of verbs) {
      await expect(runControlDmz(["ui", verb], { env })).rejects.toMatchObject({
        message: `ui ${verb} requires --ui HANDLE`,
        hint: expect.stringContaining("ui launch"),
      });
      expect(HELP_UI).toContain(`\n  ui ${verb} --ui HANDLE`);
    }
    expect(HELP).toContain(HELP_UI);
    expect(await runControlDmz(["ui", "help"])).toBe(HELP_UI);
    await expect(runControlDmz(["ui", "launch"])).rejects.toThrow("ui launch is available only from the executable CLI");
    await expect(runControlDmz(["ui", "bogus"])).rejects.toThrow('unknown ui command "bogus"');
    await expect(runControlDmz(["ui", "snapshot", "--ui", "/nowhere/ui.json"])).rejects.toThrow("could not read the ui handle");
  });

  it("offers no other fixture: the server only runs in server mode (2026-12-14-26)", () => {
    expect(HELP).not.toContain("--local-mode");
    expect(HELP_UI).not.toContain("--local-mode");
  });

  it("refuses a handle whose launch has already been stopped", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-ui-handle-"));
    try {
      const handle = join(dir, "ui.json");
      writeFileSync(handle, JSON.stringify({
        url: "http://127.0.0.1:19999", previewUrl: "http://127.0.0.1:5199/__threads.html", session: "dmz-ui-19999",
        binary: "/fixture/agent-browser", home: join(dir, "gone"), botId: "bot-1", logPath: "/fixture/server.log", chrome: null,
      }));
      await expect(runControlDmz(["ui", "snapshot", "--ui", handle])).rejects.toMatchObject({
        message: expect.stringContaining("data directory is gone"),
        hint: expect.stringContaining("ui launch"),
      });
      writeFileSync(handle, JSON.stringify({ url: "http://127.0.0.1:19999" }));
      await expect(runControlDmz(["ui", "snapshot", "--ui", handle])).rejects.toThrow("lacks previewUrl");
    } finally {
      await removeTempDir(dir);
    }
  });

  it("finds the newest Chrome for Testing that agent-browser install unpacked", () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-ui-tools-"));
    try {
      expect(installedChrome(dir, "linux")).toBeNull();
      const browsers = join(dir, ".agent-browser", "browsers");
      for (const version of ["chrome-9.0.100.1", "chrome-153.0.8010.36"]) {
        mkdirSync(join(browsers, version), { recursive: true });
        writeFileSync(join(browsers, version, "chrome"), "");
      }
      expect(installedChrome(dir, "linux")).toBe(join(browsers, "chrome-153.0.8010.36", "chrome"));
      expect(installedChrome(dir, "darwin")).toBeNull();
      const app = join(browsers, "chrome-153.0.8010.36", "Google Chrome for Testing.app", "Contents", "MacOS");
      mkdirSync(app, { recursive: true });
      writeFileSync(join(app, "Google Chrome for Testing"), "");
      expect(installedChrome(dir, "darwin")).toBe(join(app, "Google Chrome for Testing"));
    } finally {
      // synchronous removal is fine here: nothing spawned inside the directory
      void removeTempDir(dir);
    }
  });

  it("runs directly under Node's strip-only TypeScript loader", () => {
    const result = spawnSync(process.execPath, [
      "--experimental-strip-types",
      join(process.cwd(), "scripts", "control-dmz.ts"),
      "help",
    ], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("control-dmz");
  });

  it("composes doctor from the shared health and model tools", async () => {
    const callTool = vi.fn(async (name: string) => name === "get_system_health"
      ? { status: "connected", app: "dmzbot" }
      : {
          instances: [
            { instanceId: "ready", snapshot: { state: "available" } },
            { instanceId: "missing", snapshot: { state: "unavailable" } },
          ],
        });
    const result = await runControlDmz(["doctor", "--url", "http://127.0.0.1:19999"], {
      callTool: callTool as any,
    }) as any;
    expect(callTool.mock.calls.map(([name]) => name)).toEqual(["get_system_health", "list_available_models"]);
    expect(result).toMatchObject({
      ok: true,
      health: { endpoint: "http://127.0.0.1:19999" },
      availableEngines: ["ready"],
    });
  });

  it("rejects an available engine when the endpoint is not DmzBot", async () => {
    const callTool = vi.fn(async (name: string) => name === "get_system_health"
      ? { status: "connected", app: "another-app" }
      : { instances: [{ instanceId: "ready", snapshot: { state: "available" } }] });

    const result = await runControlDmz(["doctor", "--url", "http://127.0.0.1:19999"], {
      callTool: callTool as any,
    }) as any;

    expect(result.ok).toBe(false);
  });

  it("refuses to mutate a silently discovered live app", async () => {
    await expect(runControlDmz(["new-bot", "--name", "Probe"], {
      callTool: vi.fn() as any,
      env: {},
    })).rejects.toMatchObject({
      message: "mutating commands require an explicit DmzBot instance",
    });
  });

  it("maps bounded reads and dry-run actions without reimplementing them", async () => {
    const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => ({ name, args }));
    const env = { DMZBOT_URL: "http://127.0.0.1:19999" };
    await expect(runControlDmz(["messages", "--channel", "room-1", "--limit", "20"], {
      callTool: callTool as any,
      env,
    })).resolves.toEqual({ name: "get_channel_messages", args: { channel_id: "room-1", limit: 20 } });

    await expect(runControlDmz(["send", "--bot", "bot-1", "--text", "hello", "--dry-run"], {
      callTool: callTool as any,
      env: {},
    })).resolves.toMatchObject({
      dryRun: true,
      tool: "send_bot_message",
      arguments: { bot_id: "bot-1", text: "hello" },
    });
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it("maps the rewind that makes the harness rebuild instead of resume", async () => {
    // `edit` is the composer rewind. It is the only mapped way to reach a
    // replay path, which is what compaction needs to be observable at all —
    // a cleanly resumed turn never compacts.
    const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => ({ name, args }));
    const env = { DMZBOT_URL: "http://127.0.0.1:19999" };
    await expect(runControlDmz(
      ["edit", "--bot", "bot-1", "--message", "msg-9", "--text", "say that again"],
      { callTool: callTool as any, env },
    )).resolves.toEqual({
      name: "edit_bot_message",
      args: { bot_id: "bot-1", message_id: "msg-9", text: "say that again" },
    });
    await expect(runControlDmz(
      ["edit", "--bot", "bot-1", "--message", "msg-9", "--text", "again", "--task", "task-2", "--dry-run"],
      { callTool: callTool as any, env: {} },
    )).resolves.toMatchObject({
      dryRun: true,
      tool: "edit_bot_message",
      arguments: { bot_id: "bot-1", message_id: "msg-9", text: "again", task_id: "task-2" },
    });
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it("treats edit as mutating, so it cannot reach a silently discovered app", async () => {
    await expect(runControlDmz(["edit", "--bot", "b", "--message", "m", "--text", "x"], {
      callTool: vi.fn() as any,
      env: {},
    })).rejects.toMatchObject({
      message: "mutating commands require an explicit DmzBot instance",
    });
  });

  it("requires every part of an edit before calling the shared tool", async () => {
    const callTool = vi.fn();
    const env = { DMZBOT_URL: "http://127.0.0.1:19999" };
    for (const args of [
      ["edit", "--message", "m", "--text", "x"],
      ["edit", "--bot", "b", "--text", "x"],
      ["edit", "--bot", "b", "--message", "m"],
    ]) {
      await expect(runControlDmz(args, { callTool: callTool as any, env })).rejects.toThrow(/is required/);
    }
    expect(callTool).not.toHaveBeenCalled();
  });

  it("rejects invalid bounds before the shared tool is called", async () => {
    const callTool = vi.fn();
    await expect(runControlDmz(["wait", "--bot", "bot-1", "--timeout", "0"], {
      callTool: callTool as any,
      env: {},
    })).rejects.toThrow("--timeout must be a duration from 1s to 24h");
    await expect(runControlDmz(["wait", "--bot", "bot-1", "--timeout", "25h"], { callTool: callTool as any, env: {} }))
      .rejects.toThrow("--timeout must be a duration from 1s to 24h");
    expect(callTool).not.toHaveBeenCalled();
  });

  it("forwards pinned task IDs for sends, reads, waits, interrupts, and model changes", async () => {
    const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => ({ name, args }));
    const dependencies = { callTool: callTool as any, env: { DMZBOT_URL: "http://127.0.0.1:19999" } };
    for (const [command, tool, extra] of [
      ["send", "send_bot_message", ["--text", "hello"]],
      ["messages", "get_bot_messages", []],
      ["wait", "wait_for_conversation", []],
      ["interrupt", "interrupt_conversation", []],
      ["set-model", "set_bot_model", ["--instance", "claude", "--model", "model-b", "--effort", "high"]],
    ] as const) {
      await expect(runControlDmz([command, "--bot", "bot-1", "--task", "task-a", ...extra], dependencies))
        .resolves.toMatchObject({ name: tool, args: { task_id: "task-a" } });
    }
    expect(callTool.mock.calls.at(-1)?.[1]).toEqual({
      bot_id: "bot-1", task_id: "task-a", instance_id: "claude", model: "model-b", effort: "high",
    });
    await expect(runControlDmz(["set-model", "--bot", "bot-1", "--instance", "claude", "--model", "model-b"], {
      callTool: callTool as any, env: {},
    })).rejects.toThrow("explicit DmzBot instance");
  });
});

describe("control-dmz isolated verification loop", () => {
  it.each([
    "tcp://127.0.0.1:2375",
    "ssh://user@production.example/run/podman.sock",
    "ssh://user:secret@127.0.0.1/run/podman.sock",
  ])("rejects an unsafe live VM fixture endpoint: %s", async (host) => {
    await expect(launchVerificationServer({}, undefined, {
      binDir: "/fixture/bin", host, sshKey: "/fixture/key", staticDir: "/fixture/dist",
    })).rejects.toThrow("explicit loopback Podman machine");
  });

  it("launches, drives a real fake-engine turn, and removes only its test data", async () => {
    // Only node: an engine CLI installed beside it on this machine would count as an available engine.
    const nodeOnly = mkdtempSync(join(tmpdir(), "dmz-node-only-"));
    if (process.platform !== "win32") symlinkSync(process.execPath, join(nodeOnly, "node"));
    const parentEnv = {
      ...process.env,
      ...(process.platform === "win32" ? {} : { DMZ_VERIFY_NODE_DIR: nodeOnly }),
      COMPOSIO_API_KEY: "must-not-reach-the-fixture",
      DMZ_SKILLS_DIR: "/must/not/reach/the/fixture",
      XAI_API_KEY: "must-not-reach-the-fixture",
      FAKE_CLAUDE_PROBE: "fixture-scripting-knob",
    };
    const session = await launchVerificationServer(parentEnv);
    const env = session.auth!.env;
    try {
      const doctor = await runControlDmz(["doctor"], { env }) as any;
      expect(doctor.ok).toBe(true);
      expect(doctor.availableEngines).toEqual(["claude", "grokBuild"]);

      const created = await runControlDmz(["new-bot", "--name", "Verification Probe"], { env }) as any;
      const botId = created.bot.id as string;
      await runControlDmz(["send", "--bot", botId, "--text", "hello from the verification test"], { env });
      const settled = await runControlDmz(["wait", "--bot", botId, "--timeout", "20"], { env }) as any;
      expect(settled.status).toBe("settled");
      const transcript = await runControlDmz(["messages", "--bot", botId, "--limit", "10"], { env }) as any;
      expect(transcript.messages.some((message: { role?: string }) => message.role === "bot")).toBe(true);
      const fixtureEnv = JSON.parse(readFileSync(session.fixtureDumpPath, "utf8")).env as Record<string, string>;
      expect(fixtureEnv).not.toHaveProperty("COMPOSIO_API_KEY");
      expect(fixtureEnv).not.toHaveProperty("DMZ_SKILLS_DIR");
      expect(fixtureEnv).not.toHaveProperty("XAI_API_KEY");
      expect(JSON.stringify(fixtureEnv)).not.toContain("must-not-reach-the-fixture");
      expect(fixtureEnv.FAKE_CLAUDE_PROBE).toBe("fixture-scripting-knob");
    } finally {
      await session.close();
      await removeTempDir(nodeOnly);
    }
    expect(existsSync(session.info.dataDir)).toBe(false);
    expect(existsSync(session.info.logPath)).toBe(true);
  }, 30_000);

  it("allows slow starter reads and renames within the fixture launch deadline", async () => {
    slowReads.delayed.length = 0;
    let session: Awaited<ReturnType<typeof launchVerificationServer>> | undefined;
    try {
      session = await launchVerificationServer(process.env);
      expect(slowReads.delayed).toEqual(["/api/bots", expect.stringMatching(/^\/api\/bots\/[^/]+\/profile$/)]);
      const body = (await session.api!("GET", "/api/bots")).body as { bots: Array<{ name: string }> };
      expect(body.bots.some((bot) => bot.name === "Fixture Starter")).toBe(true);
    } finally {
      await session?.close();
    }
  }, 30_000);

  it("scripts the fake engine's tool calls from the launcher's environment", async () => {
    const session = await launchVerificationServer({
      ...process.env,
      FAKE_CLAUDE_TOOL_CALLS: '[{"name":"Bash","input":{"command":"pnpm control:dmz doctor","password":"fixture-secret"},"output":{"text":"fixture healthy","api_key":"fixture-output-secret"},"ok":true},{"name":"Bash","input":{"command":"false"},"output":"fixture command failed","ok":false}]',
    });
    const env = session.auth!.env;
    try {
      const created = await runControlDmz(["new-bot", "--name", "Tool Script Probe"], { env }) as any;
      const botId = created.bot.id as string;
      await runControlDmz(["send", "--bot", botId, "--text", "run both commands"], { env });
      const settled = await runControlDmz(["wait", "--bot", botId, "--timeout", "20"], { env }) as any;
      expect(settled.status).toBe("settled");
      const transcript = await runControlDmz(["messages", "--bot", botId, "--limit", "10"], { env }) as any;
      const tools = transcript.messages
        .filter((message: { kind?: string }) => message.kind === "activity")
        .map((message: { tool?: { name?: string; ok?: boolean } }) => ({ name: message.tool?.name, ok: message.tool?.ok }));
      expect(tools).toEqual([{ name: "Bash", ok: true }, { name: "Bash", ok: false }]);
      for (const message of transcript.messages.filter((message: { tool?: unknown }) => message.tool)) {
        expect(message.tool).not.toHaveProperty("input");
        expect(message.tool).not.toHaveProperty("output");
      }
      const response = await session.api!("GET", `/api/threads/${encodeURIComponent(created.bot.activeTaskId)}/messages?limit=20`);
      expect(response.status).toBe(200);
      const rendererTranscript = response.body as { messages: Array<{ kind: string; tool?: { input?: string; output?: string } }> };
      const recorded = rendererTranscript.messages.filter((message) => message.kind === "activity");
      expect(recorded[0].tool?.input).toContain("pnpm control:dmz doctor");
      expect(recorded[0].tool?.output).toContain("fixture healthy");
      expect(recorded[1].tool?.output).toBe("fixture command failed");
      expect(JSON.stringify(recorded)).not.toContain("fixture-secret");
      expect(JSON.stringify(recorded)).not.toContain("fixture-output-secret");
      // Read only the fixture database: completed previews survive hydration
      // from disk and are redacted before being persisted, not just in the UI.
      const db = new DatabaseSync(join(session.info.dataDir, "messages.db"), { readOnly: true });
      try {
        const rows = db.prepare("SELECT json FROM messages WHERE thread_id = ? AND kind = 'activity' ORDER BY rowid").all(created.bot.activeTaskId);
        const persisted = rows.map((row) => JSON.parse(String(row.json)));
        expect(persisted.map((message) => message.tool)).toEqual(recorded.map((message) => message.tool));
      } finally {
        db.close();
      }
    } finally {
      await session.close();
    }
  }, 30_000);
});
