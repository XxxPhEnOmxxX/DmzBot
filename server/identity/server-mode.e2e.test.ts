// The real server in a disposable home: what DMZ_MODE=server switches off, and what it refuses to start with.
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";

import { verificationServerArgs, verificationServerEnvironment } from "../../scripts/control-dmz.ts";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { freePortBlock } from "../testing/ports.ts";
import { runIdentityCli } from "./cli.ts";
import { internalRuleOf } from "./internal-route-permissions.ts";
import { findRoute } from "./route-gate.ts";
import { ROUTE_PERMISSIONS } from "./route-permissions.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLIC_URL = "https://dmz.example.test";

interface Server {
  url: string;
  child: ChildProcess;
  dataDir: string;
  output(): string;
}

async function start(extra: NodeJS.ProcessEnv, stdin?: string, files: Record<string, string> = {}): Promise<Server> {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-mode-"));
  mkdirSync(join(dataDir, "tmp"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dataDir, name), text);
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    instances: { claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: join(ROOT, "server", "testing", "fake-claude-cli.ts") } } },
  }));
  const port = await freePortBlock([0, 1]);
  const env = { ...verificationServerEnvironment(process.env, dataDir, port, { serverMode: false }), ...extra };
  const child = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: [stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
  child.stdin?.end(stdin);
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
  // The secret `dmzbot serve` hands the server it starts, over stdin: in server mode it opens nothing.
  const CLI_SECRET = "c".repeat(43);
  beforeAll(async () => {
    server = await ready(await start({ DMZ_MODE: "server", DMZ_PUBLIC_URL: PUBLIC_URL, DMZ_CLI_OWNER_STDIN: "1" }, `${CLI_SECRET}\n`));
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
    ["POST", "/api/auth/member-code"],
    ["POST", "/api/auth/cli-login"],
  ])("has no %s %s", async (method, path) => {
    const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(method === "POST" ? { body: "{}" } : {}) });
    expect(response.status).toBe(404);
  });

  const here = async (method: string, path: string, headers: Record<string, string> = {}) => {
    const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(method === "GET" ? {} : { body: "{}" }), signal: AbortSignal.timeout(20_000) });
    const text = await response.text();
    let body: any = text;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: response.status, body };
  };

  it("opens only the public routes to this machine without a session: 401 on every other, or 404 where it is off", async () => {
    const wrong: unknown[] = [];
    let asked = 0;
    // As from the server's own pages, so a change passes the check on where it comes from and reaches the gate.
    const ownPages = { origin: PUBLIC_URL, "sec-fetch-site": "same-origin" };
    // A page's files answer before the gate, and the token in their path is their whole authority (server/page-files.ts).
    const byToken = ["/api/page-files/", "/api/owner-page-files/", "/api/local-app-files/"];
    for (const entry of ROUTE_PERMISSIONS) {
      const path = entry.path.replace(/:\w+/g, "x").replace(/\/\*$/, "/x");
      for (const method of entry.methods) {
        const rule = findRoute(method, path)!.rule;
        if (rule === "public") continue;
        const off = rule === "off" || (rule === "turn" && internalRuleOf(method, path)?.turn === "off");
        const { status, body } = await here(method, path, ownPages);
        asked += 1;
        if (byToken.some((prefix) => path.startsWith(prefix))) {
          if (status !== (method === "GET" ? 404 : 405)) wrong.push([method, path, rule, status, body]);
          continue;
        }
        if (status !== (off ? 404 : 401) || (off && body.code !== "server_mode")) wrong.push([method, path, rule, status, body]);
      }
    }
    expect(wrong).toEqual([]);
    expect(asked).toBeGreaterThan(400);
  }, 120_000);

  it("gives the CLI's own secret no scope, and `dmzbot owner` still works, for it never asks the server", async () => {
    expect(server.output()).toContain("local requests: no trust (server mode)");
    for (const headers of [{}, { "x-dmzbot-cli-owner": CLI_SECRET }] as Record<string, string>[]) {
      for (const method of ["GET", "POST"]) expect(await here(method, "/api/auth/pairing", headers)).toMatchObject({ status: 404, body: { code: "server_mode" } });
      expect((await here("GET", "/api/auth/sessions", headers)).status).toBe(401);
      expect((await here("GET", "/api/config", headers)).status).toBe(401);
    }
    const lines: string[] = [];
    const io = { env: { DMZ_MODE: "server", DMZ_PUBLIC_URL: PUBLIC_URL }, log: (line: string) => lines.push(line), error: (line: string) => lines.push(line) };
    expect(runIdentityCli(["owner", "create", "--email", "owner@example.test", "--data-dir", server.dataDir], io), lines.join("\n")).toBe(0);
  });

  it("answers the Cloud's three routes as routes it does not have", async () => {
    for (const [method, path] of [["POST", "/api/bots/x/messages/guarded"], ["GET", "/api/bots/x/requests/y"], ["POST", "/api/bots/x/requests/y/interrupt"]] as const) {
      expect([path, await here(method, path)]).toMatchObject([path, { status: 404, body: { code: "server_mode" } }]);
    }
  });

  it("tells anyone how many engines are ready, and neither their names nor their versions", async () => {
    for (const headers of [{}, { "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https" }] as Record<string, string>[]) {
      const { status, body } = await here("GET", "/api/health/engines", headers);
      expect(status).toBe(200);
      expect(Object.keys(body).filter((key) => !["app", "engines", "sandbox"].includes(key))).toEqual([]);
      expect(body).toMatchObject({ app: "dmzbot", engines: expect.any(Number) });
      expect(body.engines).toBeGreaterThan(0);
    }
  });

  it("tells a program of this machine which process answers, and not the server's version", async () => {
    expect((await here("GET", "/api/health")).body).toEqual({ app: "dmzbot", pid: server.child.pid });
    expect((await here("GET", "/api/health", { "x-forwarded-for": "203.0.113.7" })).body).toEqual({ ok: true });
  });

  it("has no test route without the launcher's key", async () => {
    for (const headers of [{}, { "x-dmzbot-test-capability": "made-up" }] as Record<string, string>[]) {
      expect(await here("POST", "/api/testing/internal-capability", headers)).toEqual({ status: 404, body: { error: "not found" } });
    }
  });
});

describe("a server in server mode told to trust loopback as a service", () => {
  let server: Server;
  beforeAll(async () => {
    server = await ready(await start({ DMZ_MODE: "server", DMZ_PUBLIC_URL: PUBLIC_URL, DMZ_LOOPBACK_TRUST: "service" }));
  }, 60_000);
  afterAll(() => stop(server));

  it("gives this machine no scope without a session", async () => {
    for (const path of ["/api/config", "/api/bots", "/api/auth/sessions"]) expect([path, (await fetch(`${server.url}${path}`)).status]).toEqual([path, 401]);
    expect((await post(server, "/api/bots", { name: "From this machine" })).status).toBe(401);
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

const exitOf = (server: Server) => new Promise<number | null>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`still running:\n${server.output()}`)), 40_000);
  server.child.once("close", (code) => {
    clearTimeout(timer);
    resolve(code);
  });
});

describe("a server whose thread-starters.json cannot be read", () => {
  const DAMAGED = { "thread-starters.json": '{"t-1": "p_' };

  it("does not start in server mode, says why and what to do, and leaves the file as it was", async () => {
    const server = await start({ DMZ_MODE: "server", DMZ_PUBLIC_URL: PUBLIC_URL }, undefined, DAMAGED);
    try {
      expect(await exitOf(server)).toBe(1);
      expect(server.output()).toContain("DmzBot startup failed: thread-starters.json cannot be read");
      expect(server.output()).toContain("Restore it from a backup");
      expect(readFileSync(join(server.dataDir, "thread-starters.json"), "utf8")).toBe(DAMAGED["thread-starters.json"]);
    } finally {
      await stop(server);
    }
  }, 60_000);

  it("still starts without DMZ_MODE, as before", async () => {
    const server = await ready(await start({}, undefined, DAMAGED));
    await stop(server);
  }, 60_000);
});

describe("a server that may not start", () => {
  it.each([
    ["an unknown mode", { DMZ_MODE: "xyz", DMZ_PUBLIC_URL: PUBLIC_URL }, '"server"'],
    ["server mode without a public address", { DMZ_MODE: "server" }, "DMZ_PUBLIC_URL"],
  ])("exits for %s, saying what to change", async (_label, env, needle) => {
    const server = await start(env);
    try {
      expect(await exitOf(server)).toBe(1);
      expect(server.output()).toContain("DmzBot startup failed");
      expect(server.output()).toContain(needle);
    } finally {
      await stop(server);
    }
  }, 60_000);
});

describe("`dmzbot serve` in server mode, even with DMZ_LOOPBACK_TRUST=service beside it", () => {
  let home = "", output = "", serve: ChildProcess | undefined, port = 0;
  const here = (method: string, path: string) => fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { "content-type": "application/json" }, ...(method === "GET" ? {} : { body: "{}" }) });
  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "dmz-serve-server-mode-"));
    port = await freePortBlock([0, 1]);
    serve = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "server", "dmzbot.ts"), "serve", "--port", String(port), "--data-dir", join(home, "data")], {
      env: {
        ...(process.env.PATH ? { PATH: process.env.PATH } : {}), ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        HOME: home, USERPROFILE: home, DMZ_WEBHOOK_PORT: String(port + 1), DMZ_LOOPBACK_TRUST: "service", DMZ_MODE: "server", DMZ_PUBLIC_URL: PUBLIC_URL,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    serve.stdout!.on("data", (chunk) => (output += chunk));
    serve.stderr!.on("data", (chunk) => (output += chunk));
    const deadline = Date.now() + 40_000;
    // `data:` is the line after which `serve` has said everything it says about how to get in.
    while (!/^data: /m.test(output)) {
      if (serve.exitCode !== null) throw new Error(`serve exited:\n${output}`);
      if (Date.now() > deadline) throw new Error(`serve never finished starting:\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    await new Promise((resolve) => setTimeout(resolve, 4_000));
  }, 60_000);
  afterAll(async () => {
    if (serve) await waitForExit(serve, { signal: "SIGINT" });
    await removeTempDir(home);
  });

  it("not in a terminal, prints no code into a log, and keeps running", async () => {
    expect(output).toContain("local requests: no trust (server mode)");
    expect(output).not.toMatch(/Pairing code {3}[A-Z0-9]{4}-/);
    expect(output).not.toMatch(/pairing code|\bpair\b/i);
    expect(serve!.exitCode).toBeNull();
    expect((await here("GET", "/api/health")).status).toBe(200);
  });

  it("answers a request from this machine with no session as 401, and has no pairing route to mint a code from", async () => {
    for (const [method, path] of [["GET", "/api/bots"], ["GET", "/api/auth/sessions"], ["GET", "/api/config"]] as const) expect([path, (await here(method, path)).status]).toEqual([path, 401]);
    for (const method of ["GET", "POST"]) expect((await here(method, "/api/auth/pairing")).status).toBe(404);
  });
});

describe("the event socket of a server", () => {
  let fixture: IdentityServer, base = "", cookie = "";
  const proxied = { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https" };
  beforeAll(async () => {
    fixture = await startIdentityServer();
    base = /dmzbot server on (http:\/\/127\.0\.0\.1:\d+)/u.exec(fixture.output())![1]!;
    cookie = fixture.cookieFor([]);
  }, 120_000);
  afterAll(async () => { await fixture?.stop(); });

  async function refusedFeed(headers: Record<string, string>): Promise<number> {
    const ws = new WebSocket(`${base}/api/events`, { headers });
    try {
      return await Promise.race([
        once(ws, "unexpected-response").then(([, res]) => { res.resume(); return res.statusCode as number; }),
        once(ws, "open").then(() => { throw new Error("unexpectedly subscribed"); }),
      ]);
    } finally { ws.on("error", () => {}); ws.terminate(); }
  }

  it("admits only a signed-in person's same-origin browser", async () => {
    expect(await refusedFeed({ ...proxied, origin: PUBLIC_URL })).toBe(401);
    expect(await refusedFeed({ origin: base })).toBe(401);
    // Without a session nothing else is asked: the answer is 401 whatever the origin (local mode asked the origin first: 403).
    expect(await refusedFeed({})).toBe(401);
    expect(await refusedFeed({ ...proxied, cookie })).toBe(403);
    expect(await refusedFeed({ ...proxied, cookie, origin: "https://another.example" })).toBe(403);
    const ws = new WebSocket(`${base}/api/events`, { headers: { ...proxied, cookie, origin: PUBLIC_URL } });
    try {
      const message = once(ws, "message");
      const ended = once(ws, "close");
      const [first] = await message;
      expect(JSON.parse(first.toString()).frame.kind).toBe("hello");
      ws.send("not a command channel");
      await ended;
    } finally { ws.terminate(); }
  }, 60_000);
});
