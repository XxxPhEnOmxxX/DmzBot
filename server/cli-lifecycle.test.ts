import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runServe, type CliOptions } from "./cli.ts";

const mocks = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", async (original) => ({
  ...await original<typeof import("node:child_process")>(), spawn: mocks.spawn,
}));
vi.mock("./browser-engine.ts", () => ({
  browserEngineStatus: () => ({ kind: "ready" }), describeBrowserEngine: () => "Fixture browser ready",
}));
const workspaceId = "4e406646-1030-4613-8878-e227ab722ffc";
const childPid = process.pid + 1;
let dataDir: string;
let options: CliOptions;
let signalListeners: Map<NodeJS.Signals, Set<unknown>>;
const children: ChildProcess[] = [];

function childProcess(): ChildProcess {
  const child = Object.assign(new EventEmitter(), {
    pid: childPid,
    kill: vi.fn((signal: NodeJS.Signals) => {
      queueMicrotask(() => child.emit("exit", null, signal));
      return true;
    }),
  }) as unknown as ChildProcess;
  children.push(child);
  return child;
}

// Invoke only the handler installed by runServe, never signal the test runner
// or another process. The child is an EventEmitter, not a real subprocess.
function interrupt(): void {
  const handlers = process.listeners("SIGINT").filter((handler) => !signalListeners.get("SIGINT")?.has(handler));
  expect(handlers).toHaveLength(1);
  handlers[0]!("SIGINT");
}

beforeEach(() => {
  vi.resetAllMocks();
  dataDir = mkdtempSync(join(process.env.HOME!, "cli-lifecycle-"));
  options = { command: "serve", port: 18451, dataDir };
  signalListeners = new Map(["SIGINT", "SIGTERM"].map((signal) => [signal as NodeJS.Signals, new Set(process.listeners(signal))]));
  mocks.spawn.mockImplementation(() => childProcess());
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected fixture request"); }));
});

afterEach(() => {
  for (const child of children.splice(0)) child.emit("exit", 0, null);
  for (const [signal, before] of signalListeners) {
    for (const listener of process.listeners(signal)) if (!before.has(listener)) process.removeListener(signal, listener);
  }
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("CLI startup lifecycle", () => {
  it("stops its server after SIGINT during the final readiness response", async () => {
    let healthRequests = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe(`http://127.0.0.1:${options.port}/api/health`);
      healthRequests++;
      if (healthRequests === 1) return Response.json({}, { status: 503 });
      if (healthRequests === 3) interrupt();
      return Response.json({ app: "dmzbot", pid: childPid });
    }));
    expect(await runServe(options, vi.fn())).toBe(0);
    expect(healthRequests).toBe(3);
    expect(children[0]!.kill).toHaveBeenCalledWith("SIGTERM");
  });

  it("hands its server the public address and no secret, and never calls /api/auth", async () => {
    vi.stubEnv("DMZ_LAN", "1");
    const requests: string[] = [], secrets: unknown[] = [];
    let healthRequests = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const address = String(url);
      requests.push(address);
      secrets.push(new Headers(init?.headers).get("x-dmzbot-cli-owner"));
      if (address.endsWith("/api/health")) {
        return ++healthRequests === 1 ? Response.json({}, { status: 503 }) : Response.json({ app: "dmzbot", pid: childPid });
      }
      return Response.json({ environmentId: workspaceId, label: "fixture box" });
    }));
    const log = vi.fn((line: string) => { if (line.startsWith("data: ")) setTimeout(interrupt, 50); });
    expect(await runServe({ ...options, publicUrl: "https://dmz.example.test" }, log)).toBe(0);
    const [, , spawned] = mocks.spawn.mock.calls[0]! as [string, string[], { env: NodeJS.ProcessEnv; stdio: unknown[] }];
    expect(secrets.filter(Boolean)).toEqual([]);
    expect(spawned.env.DMZ_CLI_OWNER_STDIN).toBeUndefined();
    expect(spawned.stdio[0]).toBe("ignore");
    expect(spawned.env.DMZ_PUBLIC_URL).toBe("https://dmz.example.test");
    expect(spawned.env.DMZ_LAN).toBeUndefined();
    const output = log.mock.calls.map(([line]) => line).join("\n");
    expect(output).toContain('server "fixture box"');
    expect(output).toContain("Address  https://dmz.example.test");
    expect(output).not.toMatch(/pairing|\bcode\b|\bpair$/im);
    expect(requests.filter((address) => address.includes("/api/auth/"))).toEqual([]);
  });
});
