// `dmzbot` on the command line: run the server, and reach the commands an operator has in its container.
//
//   dmzbot serve [--port 8799] [--data-dir ~/.dmzbot] [--label "cab mini"] [--public-url https://host]
//   dmzbot browser install [--with-deps] | status
//   dmzbot run | send | wait | doctor | team apply | export | …
//
// This module only exports: dmzbot.ts runs main(), so bundling this file into other entries never runs it twice.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { serverVersion } from "./environment.ts";
import { CRASH_EXIT_CODE, crashed, restartLine, restartPolicy } from "./restart.ts";
import { runSentinelCli } from "./sentinel/cli.ts";
import { runConfigCli } from "./config-cli.ts";
import { routeCli, usage } from "./cli-usage.ts";
import { cliCommand, cliPrefix } from "./cli-invocation.ts"; import { defaultDataDir, type DataHomes } from "./data-dir.ts";
import { describeMs, serveReadyTimeoutMs } from "./headless/args.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

export interface CliOptions {
  command: "serve" | "browser" | "help" | "version";
  port: number;
  dataDir: string;
  label?: string;
  publicUrl?: string;
  /** `browser install [--with-deps]` */
  browserAction?: "install" | "status";
  withDeps?: boolean;
}

const COMMANDS: Record<string, CliOptions["command"]> = {
  serve: "serve", browser: "browser", help: "help", "--help": "help", "-h": "help", version: "version", "--version": "version", "-v": "version",
};

export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env, homes: DataHomes = {}): CliOptions | { error: string } {
  const [name = "help", ...rest] = argv;
  if (!Object.hasOwn(COMMANDS, name)) return { error: `unknown command "${name}"` };
  const options: CliOptions = {
    command: COMMANDS[name]!,
    port: Number(env.DMZ_PORT || 8799),
    dataDir: rest.includes("--data-dir") ? "" : defaultDataDir(env, homes.under, homes.realHome),
    withDeps: false,
  };
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    const value = () => {
      const v = rest[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`${arg} needs a value`);
      i += 1;
      return v;
    };
    try {
      if (arg === "--port") options.port = Number(value());
      else if (arg === "--data-dir") options.dataDir = resolve(value());
      else if (arg === "--label") options.label = value();
      else if (arg === "--public-url") options.publicUrl = value().replace(/\/+$/, "");
      else if (arg === "--help" || arg === "-h") options.command = "help";
      else if (options.command === "browser" && (arg === "install" || arg === "status")) options.browserAction = arg;
      else if (options.command === "browser" && arg === "--with-deps") options.withDeps = true;
      else return { error: `unknown argument "${arg}"` };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65_535) return { error: "--port must be 1-65535" };
  if (options.publicUrl !== undefined && !(/^https:\/\//i.test(options.publicUrl) && URL.canParse(options.publicUrl))) {
    return { error: "--public-url must be the https:// address people use" };
  }
  if (options.command === "browser" && !options.browserAction) return { error: "browser needs an action: install or status" };
  return options;
}

export interface CliIo {
  log(line: string): void;
  error(line: string): void;
}

export function defaultIo(): CliIo {
  return { log: (line) => console.log(line), error: (line) => console.error(line) };
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function localJson(port: number, path: string): Promise<{ status: number; body: any }> {
  // x-dmzbot-cli names the tool in the activity log; on loopback it grants nothing.
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { "x-dmzbot-cli": "1" }, signal: AbortSignal.timeout(3000) });
  const body: unknown = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function serverUp(port: number, pid?: number): Promise<boolean> {
  try {
    const { status, body } = await localJson(port, "/api/health");
    return status === 200 && body?.app === "dmzbot" && (pid === undefined || body.pid === pid);
  } catch { return false; }
}

export async function runBrowser(options: CliOptions, io: CliIo = defaultIo()): Promise<number> {
  const { browserEngineStatus, describeBrowserEngine, ensureChrome, installAgentBrowserBinary, resolveAgentBrowserBinary } = await import("./browser-engine.ts");
  const status = browserEngineStatus({ dataDir: options.dataDir });
  if (options.browserAction === "status") {
    io.log(describeBrowserEngine(status, status.kind === "ready" ? new (await import("./browser/chrome/launcher.ts")).ChromeLauncher({ dataDir: options.dataDir }).describe() : undefined));
    if (status.kind !== "ready" && status.installable) io.log("install it with:  dmzbot browser install");
    return status.kind === "ready" ? 0 : 1;
  }
  let binary = resolveAgentBrowserBinary({ dataDir: options.dataDir });
  if (binary) {
    io.log(`agent-browser is already here: ${binary}`);
  } else {
    if (status.kind !== "ready" && !status.installable) {
      io.error(status.reason);
      return 1;
    }
    try {
      binary = await installAgentBrowserBinary({ dataDir: options.dataDir, log: io.log });
    } catch (error) {
      io.error(`could not install agent-browser: ${message(error)}`);
      return 1;
    }
    io.log(`installed ${binary}`);
  }
  try {
    await ensureChrome(binary, { withDeps: options.withDeps === true, log: io.log });
  } catch (error) {
    io.error(`Chrome is not ready: ${message(error)}`);
    if (process.platform === "linux" && !options.withDeps) io.error(`on Linux, install Chrome's system libraries with: sudo env "PATH=$PATH" ${cliCommand("browser install --with-deps")}, then retry ${cliCommand("browser install")} as the user running serve`);
    return 1;
  }
  io.log("browser installed for this user and data directory; run serve as the same user, then turn it on in Settings → Desktops & browser and for each bot");
  if (process.platform === "linux" && options.withDeps) io.log(`if serve runs as another user, run ${cliCommand("browser install")} from that user's login shell too`);
  return 0;
}

export function serverEntry(here = HERE): { command: string; args: string[]; staticDir: string | null; skillsDir: string | null } {
  const bundled = join(here, "index.js");
  const root = resolve(here, "..");
  if (existsSync(bundled)) {
    const staticDir = [join(root, "dist"), join(here, "..", "ui")].find((d) => existsSync(join(d, "index.html"))) ?? null;
    const skillsDir = existsSync(join(root, "skills")) ? join(root, "skills") : null;
    return { command: process.execPath, args: [bundled], staticDir, skillsDir };
  }
  const source = join(here, "index.ts");
  const staticDir = existsSync(join(root, "dist", "index.html")) ? join(root, "dist") : null;
  return { command: process.execPath, args: ["--experimental-strip-types", source], staticDir, skillsDir: existsSync(join(root, "skills")) ? join(root, "skills") : null };
}

export async function runServe(options: CliOptions, log: (line: string) => void = console.log): Promise<number> {
  const { browserEngineStatus, describeBrowserEngine } = await import("./browser-engine.ts");
  if (await serverUp(options.port)) {
    console.error(`something already answers on http://127.0.0.1:${options.port}; use --port for a second server`);
    return 1;
  }
  const entry = serverEntry();
  if (!entry.staticDir) log("note: no built UI found next to the server; the API runs but browsers get no page (build with `pnpm exec vite build`)");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DMZ_DATA_DIR: options.dataDir,
    DMZ_PORT: String(options.port),
    DMZ_WEBHOOK_PORT: process.env.DMZ_WEBHOOK_PORT || String(options.port + 1),
  };
  delete env.DMZ_CLI_OWNER_STDIN;
  delete env.DMZ_LAN;
  if (options.publicUrl) env.DMZ_PUBLIC_URL = options.publicUrl;
  if (entry.staticDir) env.DMZ_STATIC_DIR = entry.staticDir;
  if (entry.skillsDir && !process.env.DMZ_SKILLS_DIR) env.DMZ_SKILLS_DIR = entry.skillsDir;
  if (options.label && !process.env.DMZ_ENVIRONMENT_LABEL) env.DMZ_ENVIRONMENT_LABEL = options.label;
  const child: ChildProcess = spawn(entry.command, entry.args, { env, stdio: ["ignore", "inherit", "inherit"], windowsHide: true });
  let exited: number | null = null;
  const childExit = new Promise<number>((done) => {
    child.once("error", () => { exited = 1; done(1); });
    child.once("exit", (code, signal) => { exited = code ?? (signal === "SIGTERM" || signal === "SIGINT" ? 0 : crashed(null, signal) ? CRASH_EXIT_CODE : 1); done(exited); });
  });
  let stopping: Promise<void> | null = null;
  const stop = () => {
    stopping ??= (async () => {
      if (exited === null) {
        child.kill("SIGTERM");
        const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
        timer.unref();
        await childExit;
        clearTimeout(timer);
      }
    })();
    return stopping;
  };
  let ready = false; const onSignal = () => { void stop(); }, onReload = () => { if (ready && exited === null && !stopping) try { child.kill("SIGHUP"); } catch {} };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal); if (process.platform !== "win32") process.on("SIGHUP", onReload);

  try {
    const readyTimeoutMs = serveReadyTimeoutMs(env);
    for (const deadline = Date.now() + readyTimeoutMs; Date.now() < deadline && exited === null && !stopping; await new Promise((r) => setTimeout(r, 250))) {
      if (await serverUp(options.port, child.pid)) break;
    }
    if (exited !== null) {
      if (exited !== 0) log("DmzBot could not start. See the output above.");
      return exited;
    }
    if (stopping) return await childExit;
    if (!(await serverUp(options.port, child.pid))) {
      console.error(`DmzBot did not become ready within ${describeMs(readyTimeoutMs)}. See its output above.`);
      await stop();
      return 1;
    }
    ready = true; if (stopping || exited !== null) return await childExit;
    const described = await localJson(options.port, "/.well-known/dmzbot/environment").catch(() => null);
    log("");
    log(`DmzBot ${serverVersion()} · server "${described?.body?.label ?? options.label ?? "this machine"}"`);
    log(`data: ${options.dataDir}`);
    log(describeBrowserEngine(browserEngineStatus({ dataDir: options.dataDir })));
    if (env.DMZ_PUBLIC_URL) log(`Address  ${env.DMZ_PUBLIC_URL}`);
    if (process.stdout.isTTY === true) log("Stop with Ctrl+C");
    return await childExit;
  } finally {
    await stop();
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal); if (process.platform !== "win32") process.removeListener("SIGHUP", onReload);
  }
}

/** A server exiting with RESTART_EXIT_CODE is started again here at the same address. */
export async function serveUntilStopped(options: CliOptions, run: (options: CliOptions) => Promise<number> = runServe, now: () => number = Date.now): Promise<number> {
  const policy = restartPolicy(now);
  for (;;) {
    const code = await run(options);
    if (!policy.again(code)) return code;
    console.log(`\n${restartLine(code, policy.delayMs())}`); if (policy.delayMs() > 0) await new Promise((resume) => setTimeout(resume, policy.delayMs()));
  }
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  if (argv[0] === "sentinel") return runSentinelCli(argv.slice(1));
  if (argv[0] === "config") return runConfigCli(argv.slice(1));
  if (argv[0] === "owner" || argv[0] === "identity") return (await import("./identity/cli.ts")).runIdentityCli(argv);
  if (argv[0] === "messengers") return (await import("./messengers/cli.ts")).runMessengersCli(argv.slice(1));
  if (argv[0] === "data") return (await import("./data/snapshot.ts")).runDataCli(argv.slice(1));
  const routed = routeCli(argv); if (routed.headless) return (await import("./headless/main.ts")).runHeadless(routed.argv); argv = routed.argv;
  const options = parseArgs(argv);
  if ("error" in options) {
    console.error(`${options.error}\nAll commands and options: ${cliCommand("--help")}`);
    return 2;
  }
  process.env.DMZ_DATA_DIR = options.dataDir;
  switch (options.command) {
    case "serve":
      return serveUntilStopped(options);
    case "version":
      console.log(serverVersion());
      return 0;
    case "browser":
      return runBrowser(options);
    default:
      console.log(usage(cliPrefix()));
      return 0;
  }
}
