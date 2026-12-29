// Prove the built server starts with no node_modules in reach. dist-server is
// copied out of the repo first: inside it, a bare import still resolves by
// walking up to ./node_modules.
// It is the server mode's start (https: DMZ_PUBLIC_URL) and what a stranger gets there; what needs a signed-in
// person is the fixture's (2026-12-14-26, 4b.8). Linux alone: the bot box only comes up there.
import { execFile, spawn } from "node:child_process";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { Worker } from "node:worker_threads";
import { browserBundlePaths, browserBundleSpec } from "../server/browser-bundle-release.ts";
import { STARTER_APPS } from "../server/local-apps/starters.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({ options: { "browser-bundle": { type: "string" } } });
const browserBundle = values["browser-bundle"];
let browserSpec;
if (browserBundle !== undefined) {
  assert(isAbsolute(browserBundle), "--browser-bundle must be an absolute staged browser target directory");
  const manifest = JSON.parse(readFileSync(join(browserBundle, "manifest.json"), "utf8"));
  browserSpec = browserBundleSpec(manifest.target);
  assert.equal(manifest.target, `${process.platform}-${process.arch}`, "--browser-bundle must match this Node host's platform and architecture");
  assert.equal(manifest.schemaVersion, browserSpec.schemaVersion, "Unsupported browser bundle manifest");
  const paths = browserBundlePaths(browserBundle, manifest.target);
  for (const component of ["engine", "chrome"]) {
    assert.equal(manifest[component]?.version, browserSpec[component].version);
    assert.equal(manifest[component]?.executable, browserSpec[component].executable);
    assert(statSync(paths[component]).isFile(), `Missing bundled ${component}`);
  }
}
/** Asked of the OS (listen on 0), not picked at random: Windows reserves port
 * ranges (Hyper-V and WinNAT exclusions). Every listener stays open until all
 * are bound, so the ports differ. */
async function freePorts(count) {
  const servers = [];
  try {
    for (let i = 0; i < count; i++) {
      const server = createServer();
      servers.push(server);
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
    }
    return servers.map((server) => server.address().port);
  } finally {
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(() => resolve()))));
  }
}

const staging = mkdtempSync(join(tmpdir(), "dmz-smoke-"));
const home = mkdtempSync(join(tmpdir(), "dmz-smoke-home-"));
const [port, webhookPort] = await freePorts(2);

// DMZ_SMOKE_DIST lets the release workflow aim this at a packaged app's
// Resources/server tree instead of the repo build.
try {
  // A desktop install can live beneath a user's CommonJS package scope.
  writeFileSync(join(staging, "package.json"), '{"type":"commonjs"}\n');
  cpSync(process.env.DMZ_SMOKE_DIST ?? join(root, "dist-server"), join(staging, "server"), { recursive: true });
  if (browserBundle) cpSync(resolve(browserBundle), join(staging, "browser-engine"), { recursive: true });
} catch (error) {
  for (const directory of [staging, home]) rmSync(directory, { recursive: true, force: true });
  throw error;
}

const fixtureEnv = {
  ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
  ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
  HOME: home,
  USERPROFILE: home,
  APPDATA: join(home, "AppData", "Roaming"),
  LOCALAPPDATA: join(home, "AppData", "Local"),
  XDG_CONFIG_HOME: join(home, ".config"),
  XDG_CACHE_HOME: join(home, ".cache"),
  XDG_DATA_HOME: join(home, ".local", "share"),
  DMZ_DATA_DIR: join(home, ".dmzbot"),
  DMZ_PORT: String(port),
  DMZ_WEBHOOK_PORT: String(webhookPort),
  DMZ_PUBLIC_URL: "https://smoke.example.test",
  ...(browserBundle ? {
    DMZ_RESOURCES_PATH: staging,
    // A global engine on the developer's PATH must not make this test pass.
    PATH: process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32") : "/usr/bin:/bin",
  } : {}),
};

const child = spawn(process.execPath, [join(staging, "server", "index.js")], {
  cwd: staging,
  env: fixtureEnv,
  stdio: ["ignore", "pipe", "pipe"],
});

let output = "";
child.stdout.on("data", (chunk) => (output += chunk));
child.stderr.on("data", (chunk) => (output += chunk));

// Best effort: Windows (and sometimes Linux) holds file handles past the
// process, so removing the scratch dir right after the kill raises EPERM/EACCES.
const cleanup = () => {
  child.kill("SIGKILL");
  for (const dir of [staging, home]) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
    }
  }
};

const deadline = Date.now() + 45_000;
let listening = false;
while (Date.now() < deadline) {
  if (child.exitCode !== null) break;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    if (res.ok) {
      listening = true;
      break;
    }
  } catch {
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
}

// The image ships dist-server without the repo's package.json (Dockerfile): the version must come from the bundle.
let versionReport = null;
if (listening) {
  try {
    versionReport = (await (await fetch(`http://127.0.0.1:${port}/.well-known/dmzbot/environment`, { signal: AbortSignal.timeout(5_000) })).json()).version;
  } catch (error) { versionReport = String(error); }
}

// The starter apps' pages are files beside the bundle (local-apps/starters/, copied by the server build): each one
// is there, and not empty. Listing and serving them takes a session.
let startersReport = null;
try {
  const missing = STARTER_APPS.filter((app) => {
    try { return statSync(join(staging, "server", "local-apps", "starters", app.file)).size === 0; } catch { return true; }
  }).map((app) => app.file);
  startersReport = { missing };
} catch (error) { startersReport = { error: String(error) }; }

// What a stranger gets from the server in server mode: nobody on this machine is its owner, the API answers 401 or
// 403 whatever the address and the Host header say, and through a proxy the health probe says only ok.
let strangerReport = null;
if (listening) {
  const base = `http://127.0.0.1:${port}`;
  const status = async (path, init = {}) => (await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(10_000) })).status;
  try {
    const proxied = await fetch(`${base}/api/health`, { headers: { "x-forwarded-for": "203.0.113.9" }, signal: AbortSignal.timeout(10_000) });
    strangerReport = {
      list: await status("/api/bots"),
      listAsLocalhost: await status("/api/bots", { headers: { host: "localhost" } }),
      create: await status("/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Package smoke" }) }),
      proxiedHealth: await proxied.text(),
    };
  } catch (error) { strangerReport = { error: String(error) }; }
}

// Bundling relocates import.meta.url, so a proxy's sibling paths can resolve one
// level too high while /api/health still answers: check the paths the server
// actually resolved, from inside the staged copy.
const probe = join(staging, "server", "probe-proxy-paths.mjs");
writeFileSync(
  probe,
  [
    'import { existsSync } from "node:fs";',
    'import { SPAWNED_PROXIES } from "./proxy-paths.js";',
    "const missing = Object.entries(SPAWNED_PROXIES).filter(([, p]) => !existsSync(p));",
    "console.log(JSON.stringify({ resolved: SPAWNED_PROXIES, missing }));",
  ].join("\n"),
);

let proxyReport = null;
try {
  const { stdout } = await promisify(execFile)(process.execPath, [probe], { cwd: staging, env: fixtureEnv });
  proxyReport = JSON.parse(stdout);
} catch (error) {
  proxyReport = { error: String((error && error.message) || error) };
}

// The thread of the WhatsApp connection reads its WebAssembly as it loads, then asks for its session: that far it reaches
// nothing outside.
const whatsAppLine = await new Promise((done) => {
  const thread = new Worker(join(staging, "server", "messengers", "drivers", "whatsapp-qr.worker.js"), { env: {}, stdout: true, stderr: true });
  const end = (report) => { clearTimeout(timer); void thread.terminate().then(() => done(report)); };
  const timer = setTimeout(() => end({ error: "it said nothing" }), 20_000);
  thread.once("message", ({ ask }) => end({ ask }));
  thread.once("error", (error) => end({ error: String(error) }));
});

// The public MCP process is a second packaged entry point. Closing stdin right
// after a request proves shutdown lets the final JSON-RPC frame drain.
let mcpReport = null;
if (listening) {
  const mcp = spawn(process.execPath, [join(staging, "server", "mcp-server.js")], {
    cwd: staging,
    env: fixtureEnv,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  mcp.stdout.on("data", (chunk) => (stdout += chunk));
  mcp.stderr.on("data", (chunk) => (stderr += chunk));
  const initialize = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "package-smoke", version: "1" } },
  });
  mcp.stdin.write(`${initialize}\n`);
  const initDeadline = Date.now() + 8_000;
  while (Date.now() < initDeadline && !stdout.split("\n").some((line) => line.includes('"id":1'))) {
    if (mcp.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  // EOF without waiting: if the stdio close path exits before buffered frames
  // drain, id 3 will be missing. (Its tools need a session; the handshake and the drain do not.)
  mcp.stdin.end(`${JSON.stringify({ jsonrpc: "2.0", id: 3, method: "ping" })}\n`);
  const closed = new Promise((resolve) => mcp.once("close", (code, signal) => resolve({ code, signal })));
  let timeout;
  const exit = await Promise.race([
    closed,
    new Promise((resolve) => {
      timeout = setTimeout(() => resolve({ timeout: true }), 10_000);
    }),
  ]);
  clearTimeout(timeout);
  if (exit.timeout) {
    mcp.kill("SIGKILL");
    await closed;
  }
  try {
    const responses = stdout.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    mcpReport = { exit, responses, stderr };
  } catch (error) {
    mcpReport = { exit, stdout, stderr, error: String(error) };
  }
}

// The published command runs from the bundle too. `--version` needs no server; `doctor` asks this one without a
// session and must read its descriptor: the server's version, and no "too old" for a server that says nothing of jobs.
let headlessReport = null;
if (listening) {
  const runCli = (args) => new Promise((resolve) => {
    const cli = spawn(process.execPath, [join(staging, "server", "dmzbot.js"), ...args], {
      cwd: staging, env: { ...fixtureEnv, DMZBOT_URL: `http://127.0.0.1:${port}` }, stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    cli.stdout.on("data", (chunk) => (stdout += chunk));
    cli.stderr.on("data", (chunk) => (stderr += chunk));
    const timer = setTimeout(() => cli.kill("SIGKILL"), 20_000);
    cli.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout: stdout.trim(), stderr }); });
  });
  try {
    const version = await runCli(["--version"]);
    const doctor = await runCli(["doctor", "--json"]);
    headlessReport = { version, doctor: { code: doctor.code, body: JSON.parse(doctor.stdout), stderr: doctor.stderr } };
  } catch (error) {
    headlessReport = { error: String((error && error.message) || error) };
  }
}

// The server refuses to start where it would not be a server's: each refusal exits at once, serves nothing and names
// the variable to change (2026-12-14-26, 4b.1).
const REFUSALS = [
  { name: "an address without https:", env: { DMZ_PUBLIC_URL: "http://smoke.example.test" }, mentions: "DMZ_PUBLIC_URL" },
  { name: "DMZ_DESKTOP_PARENT", env: { DMZ_DESKTOP_PARENT: "1" }, mentions: "DMZ_DESKTOP_PARENT" },
  { name: "DMZ_LOOPBACK_TRUST", env: { DMZ_LOOPBACK_TRUST: "service" }, mentions: "DMZ_LOOPBACK_TRUST" },
  { name: "DMZ_MODE=local", env: { DMZ_MODE: "local" }, mentions: "DMZ_MODE" },
];
const refusalReports = [];
if (listening) {
  for (const refusal of REFUSALS) {
    const refusedHome = mkdtempSync(join(tmpdir(), "dmz-smoke-refused-"));
    const [refusedPort, refusedWebhookPort] = await freePorts(2);
    const refused = spawn(process.execPath, [join(staging, "server", "index.js")], {
      cwd: staging,
      env: { ...fixtureEnv, HOME: refusedHome, USERPROFILE: refusedHome, DMZ_DATA_DIR: join(refusedHome, ".dmzbot"),
        DMZ_PORT: String(refusedPort), DMZ_WEBHOOK_PORT: String(refusedWebhookPort), ...refusal.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let refusedOutput = "";
    refused.stdout.on("data", (chunk) => (refusedOutput += chunk));
    refused.stderr.on("data", (chunk) => (refusedOutput += chunk));
    const exit = await Promise.race([
      new Promise((resolve) => refused.once("exit", (code) => resolve({ code }))),
      new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 20_000).unref()),
    ]);
    if (exit.timeout) refused.kill("SIGKILL");
    let serving = false;
    try { serving = (await fetch(`http://127.0.0.1:${refusedPort}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { /* nothing listens */ }
    refusalReports.push({ name: refusal.name, exit, serving, named: refusedOutput.includes(refusal.mentions), output: refusedOutput.slice(-500) });
    try { rmSync(refusedHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the OS will reap it */ }
  }
}

// The container image runs the server through server-launcher.js: it must start
// the server as its own child, through the bootstrap that keeps Node's compile
// cache on the data volume, and SIGTERM must end both with a clean exit.
let launcherReport = null;
if (listening && process.platform !== "win32") {
  const launcherHome = mkdtempSync(join(tmpdir(), "dmz-smoke-launcher-"));
  const [launcherPort, launcherWebhookPort] = await freePorts(2);
  const launcher = spawn(process.execPath, [join(staging, "server", "server-launcher.js")], {
    cwd: staging,
    env: { ...fixtureEnv, HOME: launcherHome, USERPROFILE: launcherHome, DMZ_DATA_DIR: join(launcherHome, ".dmzbot"), DMZ_PORT: String(launcherPort), DMZ_WEBHOOK_PORT: String(launcherWebhookPort) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let launcherOutput = "";
  launcher.stdout.on("data", (chunk) => (launcherOutput += chunk));
  launcher.stderr.on("data", (chunk) => (launcherOutput += chunk));
  const exited = new Promise((resolve) => launcher.once("exit", (code, signal) => resolve({ code, signal })));
  try {
    let serverPid = null;
    const until = Date.now() + 45_000;
    while (Date.now() < until && launcher.exitCode === null && serverPid === null) {
      try {
        const health = await (await fetch(`http://127.0.0.1:${launcherPort}/api/health`, { signal: AbortSignal.timeout(2_000) })).json();
        if (Number.isSafeInteger(health.pid)) serverPid = health.pid;
      } catch { /* not up yet */ }
      if (serverPid === null) await new Promise((resolve) => setTimeout(resolve, 300));
    }
    // The bootstrap writes the cache about 10 s after the server starts.
    const launcherCache = join(launcherHome, ".dmzbot", "cache", "node-compile");
    let cached = false;
    for (const written = Date.now() + 30_000; serverPid !== null && !cached && Date.now() < written && launcher.exitCode === null;) {
      try { cached = readdirSync(launcherCache).some((name) => /^v\d+\.\d+\.\d+-/.test(name)); } catch { /* not yet */ }
      if (!cached) await new Promise((resolve) => setTimeout(resolve, 300));
    }
    launcher.kill("SIGTERM");
    let timer;
    const exit = await Promise.race([exited, new Promise((resolve) => { timer = setTimeout(() => resolve({ timeout: true }), 20_000); })]);
    clearTimeout(timer);
    let stillServing = false;
    try { await fetch(`http://127.0.0.1:${launcherPort}/api/health`, { signal: AbortSignal.timeout(2_000) }); stillServing = true; } catch { /* stopped */ }
    launcherReport = { serverPid, launcherPid: launcher.pid, cached, exit, stillServing, output: launcherOutput.slice(-2_000) };
  } catch (error) {
    launcherReport = { error: String(error), output: launcherOutput.slice(-2_000) };
  } finally {
    if (launcher.exitCode === null) launcher.kill("SIGKILL");
    try { rmSync(launcherHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the OS will reap it */ }
  }
}

cleanup();

if (launcherReport && (launcherReport.error || !launcherReport.serverPid || launcherReport.serverPid === launcherReport.launcherPid ||
  !launcherReport.cached || launcherReport.exit?.code !== 0 || launcherReport.stillServing)) {
  console.error("the packaged container launcher did not run the server as its child on its compile cache and stop it cleanly:");
  console.error(JSON.stringify(launcherReport, null, 2));
  process.exit(1);
}

if (!listening) {
  console.error(`the packaged server never served /api/health on port ${port}.`);
  console.error(`exit code: ${child.exitCode}`);
  console.error(output.trim() || "(no output)");
  process.exit(1);
}

const repoVersion = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
if (!process.env.DMZ_SMOKE_DIST && versionReport !== repoVersion) {
  console.error(`The packaged server reports version ${JSON.stringify(versionReport)}, not ${repoVersion}.`);
  process.exit(1);
}

if (!startersReport || startersReport.error || startersReport.missing.length > 0) {
  console.error("the packaged server's starter apps are not beside the bundle:", startersReport);
  process.exit(1);
}

if (!proxyReport || proxyReport.error || proxyReport.missing.length > 0) {
  console.error("spawned proxy paths do not resolve inside the packaged server dir:");
  console.error(JSON.stringify(proxyReport, null, 2));
  console.error("\nthe server would still answer /api/health — and every one of these");
  console.error("features would be dead: permission prompts, computer use, dweb, peer comms.");
  process.exit(1);
}

if (whatsAppLine.ask !== "read") {
  console.error("the thread of the packaged WhatsApp connection did not start, or its WebAssembly is not beside it:", whatsAppLine);
  process.exit(1);
}

if (
  !mcpReport ||
  mcpReport.error ||
  mcpReport.exit?.timeout ||
  mcpReport.exit?.code !== 0 ||
  mcpReport.responses?.find((response) => response.id === 1)?.result?.serverInfo?.name !== "dmzbot-mcp" ||
  JSON.stringify(mcpReport.responses?.find((response) => response.id === 3)?.result) !== "{}"
) {
  console.error("the packaged MCP stdio server failed its initialize-and-drain smoke test:");
  console.error(JSON.stringify(mcpReport, null, 2));
  process.exit(1);
}

const doctorBody = headlessReport?.doctor?.body;
if (!headlessReport || headlessReport.error || headlessReport.version.code !== 0 || !headlessReport.version.stdout ||
  doctorBody?.health?.app !== "dmzbot" || doctorBody?.server?.version !== versionReport ||
  (doctorBody?.problems ?? []).some((problem) => /too old/.test(problem))) {
  console.error("the packaged dmzbot command failed --version or doctor without a session:");
  console.error(JSON.stringify(headlessReport, null, 2));
  process.exit(1);
}

const refusedOpen = refusalReports.filter((report) => report.exit.timeout || report.exit.code === 0 || report.exit.code === null || report.serving || !report.named);
if (refusalReports.length !== REFUSALS.length || refusedOpen.length > 0) {
  console.error("the packaged server did not refuse to start, naming the variable, for:", refusedOpen.length > 0 ? refusedOpen : refusalReports);
  process.exit(1);
}

const count = Object.keys(proxyReport.resolved).length;
const closed = (code) => code === 401 || code === 403;
if (!strangerReport || strangerReport.error || !closed(strangerReport.list) || !closed(strangerReport.listAsLocalhost) || !closed(strangerReport.create) ||
  strangerReport.proxiedHealth !== '{"ok":true}') {
  console.error("the packaged server did not hold the line against a stranger on this machine, or its health probe says more than ok through a proxy:", strangerReport);
  process.exit(1);
}
console.log(`packaged server started with no node_modules in reach (port ${port}) ✓`);
console.log(`all ${count} spawned proxy paths resolve inside the packaged server dir ✓`);
console.log("packaged WhatsApp connection starts its thread, with its WebAssembly beside it ✓");
console.log("packaged MCP stdio server answered its handshake and flushed its final frames ✓");
console.log("packaged dmzbot command ran from the bundle: --version, and doctor read the server without a session ✓");
console.log(`packaged server's starter app pages sit beside the bundle (${STARTER_APPS.length}) ✓`);
console.log(`packaged server refuses to start for ${REFUSALS.map((refusal) => refusal.name).join(", ")} ✓`);
console.log("packaged server gives a stranger on this machine 401/403, and only ok through a proxy ✓");
if (launcherReport) console.log("packaged container launcher ran the server as its child and stopped it cleanly ✓");
