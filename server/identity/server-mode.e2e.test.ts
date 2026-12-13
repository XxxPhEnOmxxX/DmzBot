// The real server in a disposable home: what DMZ_MODE=server switches off, and what it refuses to start with.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { verificationServerArgs, verificationServerEnvironment } from "../../scripts/control-dmz.ts";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { freePortBlock } from "../testing/ports.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLIC_URL = "https://dmz.example.test";

interface Server {
  url: string;
  child: ChildProcess;
  dataDir: string;
  output(): string;
}

async function start(extra: NodeJS.ProcessEnv): Promise<Server> {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-mode-"));
  mkdirSync(join(dataDir, "tmp"), { recursive: true });
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    instances: { claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: join(ROOT, "server", "testing", "fake-claude-cli.ts") } } },
  }));
  const port = await freePortBlock([0, 1]);
  const env = { ...verificationServerEnvironment(process.env, dataDir, port), ...extra };
  const child = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));
  return { url: `http://127.0.0.1:${port}`, child, dataDir, output: () => output };
}

async function ready(server: Server): Promise<Server> {
  const deadline = Date.now() + 40_000;
  for (;;) {
    if (server.child.exitCode !== null) throw new Error(`server exited:\n${server.output()}`);
    const health = await fetch(`${server.url}/api/health`, { signal: AbortSignal.timeout(1_000) }).catch(() => null);
    if (health?.ok) return server;
    if (Date.now() > deadline) throw new Error(`server never answered:\n${server.output()}`);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

async function stop(server: Server | undefined): Promise<void> {
  if (!server) return;
  await waitForExit(server.child, { signal: "SIGTERM" });
  await removeTempDir(server.dataDir);
}

const post = (server: Server, path: string, body: unknown = {}) =>
  fetch(`${server.url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("a server in server mode", () => {
  let server: Server;
  beforeAll(async () => {
    server = await ready(await start({ DMZ_MODE: "server", DMZ_PUBLIC_URL: PUBLIC_URL }));
  }, 60_000);
  afterAll(() => stop(server));

  it.each([
    ["POST", "/api/auth/pair"],
    ["POST", "/api/pair"],
    ["GET", "/api/auth/pairing"],
    ["POST", "/api/auth/pairing"],
    ["DELETE", "/api/auth/pairing/abc"],
    ["POST", "/api/auth/email/start"],
    ["POST", "/api/auth/email/verify"],
    ["POST", "/api/auth/email/app-verify"],
    ["GET", "/pair/extension"],
    ["POST", "/api/auth/member-code"],
    ["POST", "/api/auth/cli-login"],
  ])("has no %s %s", async (method, path) => {
    const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(method === "POST" ? { body: "{}" } : {}) });
    expect(response.status).toBe(404);
  });

  it("treats this machine as a service, not the owner", async () => {
    const session = (await (await fetch(`${server.url}/api/auth/session`)).json()) as { scopes: string[]; trust?: string };
    expect(session).toMatchObject({ scopes: ["client"], trust: "service" });
    expect((await fetch(`${server.url}/api/config`)).status).toBe(403);
  });
});

describe("a server without DMZ_MODE", () => {
  let server: Server;
  beforeAll(async () => {
    server = await ready(await start({}));
  }, 60_000);
  afterAll(() => stop(server));

  it("still pairs a device as before", async () => {
    const opened = await post(server, "/api/auth/pairing", { label: "Fixture phone" });
    expect(opened.status).toBe(200);
    const { code } = (await opened.json()) as { code: string };
    expect((await post(server, "/api/auth/pair", { code, label: "Fixture phone" })).status).toBe(200);
  });
});

describe("a server that may not start", () => {
  it.each([
    ["an unknown mode", { DMZ_MODE: "xyz", DMZ_PUBLIC_URL: PUBLIC_URL }, '"server"'],
    ["server mode without a public address", { DMZ_MODE: "server" }, "DMZ_PUBLIC_URL"],
  ])("exits for %s, saying what to change", async (_label, env, needle) => {
    const server = await start(env);
    try {
      const exit = await new Promise<number | null>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`still running:\n${server.output()}`)), 40_000);
        server.child.once("close", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      });
      expect(exit).toBe(1);
      expect(server.output()).toContain("DmzBot startup failed");
      expect(server.output()).toContain(needle);
    } finally {
      await stop(server);
    }
  }, 60_000);
});
