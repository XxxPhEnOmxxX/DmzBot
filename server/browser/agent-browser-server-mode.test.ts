// agent-browser is off in server mode (decisions.md#agent-browser-e-14-19): there the bots' browsers run only on the
// Chrome engine, in the bot box. This file proves, by behaviour, that none of agent-browser's process-creating sites
// starts a process in server mode, and that local mode still does. The ratchet in server/bot-box/every-bot-process.test.ts
// points here for each of these sites:
//   server/browser-engine.ts (its commands, its version and `agent-browser install`)
//   server/browser-runtime.ts (its MCP server)
//   server/browser/chrome/sidecar.ts (its `open`)
import * as childProcess from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", async (original) => {
  const actual = await original<typeof import("node:child_process")>();
  return { ...actual, spawn: vi.fn(actual.spawn), execFile: vi.fn(actual.execFile) };
});

import { removeTempDir } from "../testing/cleanup.ts";
import { browserEngineStatus, cachedAgentBrowserVersion, closeBrowserSession, ensureChrome, inRunningBrowser, setBrowserViewport } from "../browser-engine.ts";
import { BrowserRuntime } from "../browser-runtime.ts";
import { IdentitySidecars } from "./chrome/sidecar.ts";
import { AgentBrowserOffError } from "./config.ts";

const spawn = vi.mocked(childProcess.spawn);
const execFile = vi.mocked(childProcess.execFile);
const root = mkdtempSync(join(tmpdir(), "dmz-agent-browser-off-"));
const binary = join(root, process.platform === "win32" ? "agent-browser.exe" : "agent-browser");
writeFileSync(binary, "", { mode: 0o755 });
afterAll(() => removeTempDir(root));
const env = { HOME: root, USERPROFILE: root, AGENT_BROWSER_SESSION: "bot-a", AGENT_BROWSER_SOCKET_DIR: join(root, "s"), AGENT_BROWSER_HEADLESS: "1" };
const spec = { command: binary, args: ["mcp"], env };

describe("agent-browser in server mode", () => {
  beforeEach(() => { vi.stubEnv("DMZ_MODE", "server"); spawn.mockClear(); execFile.mockClear(); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("is not ready, says why, and offers no install, even where DMZ_AGENT_BROWSER_PATH names one", () => {
    vi.stubEnv("DMZ_AGENT_BROWSER_PATH", binary);
    const status = browserEngineStatus();
    expect(status).toMatchObject({ kind: "unavailable", installable: false });
    expect(status.kind === "unavailable" ? status.reason : "").toMatch(/agent-browser is off in server mode/);
    expect(spawn).not.toHaveBeenCalled();
    expect(execFile).not.toHaveBeenCalled();
  });

  it("runs none of its commands: close, a read of the running browser, the viewport, the version", async () => {
    expect(await closeBrowserSession(binary, env, 2_000)).toBe(false);
    await expect(inRunningBrowser(binary, env, ["get", "url"], 2_000)).resolves.toBeNull();
    expect(await setBrowserViewport(binary, env, undefined, 2_000)).toBe(false);
    expect(cachedAgentBrowserVersion(binary)).toBeNull();
    expect(spawn).not.toHaveBeenCalled();
    expect(execFile).not.toHaveBeenCalled();
  });

  it("does not run `agent-browser install`", async () => {
    await expect(ensureChrome(binary, { env })).rejects.toThrow(AgentBrowserOffError);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("starts no MCP server: a bot's call is refused before its process would start", async () => {
    const runtime = new BrowserRuntime({ idleMs: 500 });
    try {
      await expect(runtime.agentRpc("bot-a", spec, "tools/list", {})).rejects.toThrow(AgentBrowserOffError);
    } finally {
      await runtime.closeAll();
    }
    expect(spawn).not.toHaveBeenCalled();
  });

  it("runs no `open` for the identity sidecar", async () => {
    const sidecars = new IdentitySidecars({ start: vi.fn() });
    await expect(sidecars.ensure("bot-a", spec, {} as Parameters<IdentitySidecars["ensure"]>[2])).rejects.toThrow(AgentBrowserOffError);
    expect(spawn).not.toHaveBeenCalled();
    expect(execFile).not.toHaveBeenCalled();
  });
});

describe("agent-browser in local mode", () => {
  beforeEach(() => { spawn.mockClear(); execFile.mockClear(); });

  it("still runs its commands", async () => {
    await closeBrowserSession(binary, env, 2_000);
    expect(spawn).toHaveBeenCalled();
  });

  it("still starts its MCP server", async () => {
    const runtime = new BrowserRuntime({ idleMs: 500 });
    try {
      await runtime.agentRpc("bot-a", spec, "tools/list", {}).catch(() => undefined);
    } finally {
      await runtime.closeAll();
    }
    expect(spawn).toHaveBeenCalled();
  });
});
