import { execFile, spawn, type ChildProcess, type StdioOptions } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import type { Readable, Writable } from "node:stream";

import { spawnBotWork } from "../../oom-score.ts";
import { pipeTransport, type CdpTransport } from "../cdp/transport.ts";
import { chromeArgs, chromeEnv, type ChromeEnvInput, type ChromeFlagsInput } from "./flags.ts";
import { diagnoseLaunchFailure, type BrowserHostError } from "./host-setup.ts";
import type { ProcessRegistry } from "./processes.ts";
import { devShmIsSmall } from "./shm.ts";
import type { LauncherBox } from "./wrapper.ts";

export interface LaunchOptions extends ChromeFlagsInput, Omit<ChromeEnvInput, "host"> {
  /** A resolved Chrome or Chrome for Testing executable. */
  executablePath: string;
  env?: NodeJS.ProcessEnv;
  /** A first launch on a fresh machine can take half a minute (font caches, a virus scan of the binary). */
  handshakeTimeoutMs?: number;
  registry?: ProcessRegistry | null;
  /** A command Chrome starts under, its own command line following, such as a private mount namespace. */
  wrap?: { command: string; args: readonly string[] } | null;
  /** The bot box Chrome runs in (BotBox.browserBox, asked with CHROME_SECCOMP_FD): its profile is bound back read-write. */
  box?: LauncherBox | null;
  /** In the box, the other folders Chrome writes (its downloads), bound back read-write. */
  boxWritable?: readonly string[];
}

/** The DevTools pipe takes descriptors 3 and 4, so bubblewrap reads the box's seccomp filter on 5. */
export const CHROME_SECCOMP_FD = 5;

/** Security: all a boxed Chrome keeps of the server's environment. Not the box's allow-list for engines, whose prefixes
 * admit the engines' keys: Chrome reads none. Its process marker and the setuid sandbox helper's path are no secret. */
const BOXED_CHROME_ENV: ReadonlySet<string> = new Set(["PATH", "HOME", "LANG", "LANGUAGE", "TZ", "DMZ_BROWSER_PROFILE", "CHROME_DEVEL_SANDBOX"]);
const boxedChromeKeeps = (name: string) => BOXED_CHROME_ENV.has(name) || name.startsWith("LC_");

/** Server mode, a function of BotBox.browserBox: the box for one Chrome, or null where the bots are not boxed. It throws
 * BoxRequiredError where the box is required and missing, and that Chrome must not start. */
export type ChromeBox = (seccompFd: number, ro: readonly string[]) => LauncherBox | null;

/**
 * What starts Chrome. Security: in the box, bubblewrap with the box's options, the profile and `boxWritable` bound back,
 * HOME the box's /tmp and only the box's environment (no key or setting of the server's); `seccomp` is the filter the
 * caller hands it on CHROME_SECCOMP_FD. Without a box, Chrome itself, under `wrap` when given, as before.
 */
export function chromeCommand(
  options: Pick<LaunchOptions, "executablePath" | "userDataDir" | "wrap" | "box" | "boxWritable">,
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
): { command: string; args: string[]; env: NodeJS.ProcessEnv; seccomp: string | null } {
  const chrome = options.wrap ? [options.wrap.command, ...options.wrap.args, options.executablePath, ...argv] : [options.executablePath, ...argv];
  const box = options.box;
  if (!box) return { command: chrome[0]!, args: chrome.slice(1), env, seccomp: null };
  const binds = [options.userDataDir, ...options.boxWritable ?? []].flatMap((folder) => ["--bind", folder, folder]);
  const kept: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(env).filter(([name, value]) => value !== undefined && boxedChromeKeeps(name)));
  return { command: box.bwrap, args: [...box.options, ...binds, "--setenv", "HOME", "/tmp", "--", ...chrome], env: kept, seccomp: box.seccomp };
}

export interface BrowserVersion {
  product: string;
  userAgent: string;
  protocolVersion: string;
  revision: string;
}

export interface ChromeExit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export interface ChromeProcess {
  readonly pid: number;
  readonly argv: readonly string[];
  /** The pipe; nothing else can reach this Chrome's DevTools. */
  readonly transport: CdpTransport;
  readonly version: BrowserVersion;
  readonly exited: Promise<ChromeExit>;
  /** The last part of what Chrome printed. */
  output(): string;
  /** Waits for Chrome to exit (after Browser.close), then terminates and finally kills it. */
  close(graceMs?: number): Promise<ChromeExit>;
  kill(): Promise<ChromeExit>;
}

export class ChromeLaunchError extends Error {
  readonly output: string;

  /** The host setup Chrome needs, when that is why it could not start, is the cause. */
  constructor(message: string, output: string, host: BrowserHostError | null = null) {
    super(message, host ? { cause: host } : undefined);
    this.name = "ChromeLaunchError";
    this.output = output;
  }
}

const OUTPUT_LIMIT = 64 * 1024;

/** A binary's first start on a machine: Windows scans a newly downloaded Chrome before it runs, over 60 s for Chrome
 * for Testing 156 on GitHub's Windows runner. */
export const FIRST_START_MS = 120_000;
const HANDSHAKE_ID = 0;

function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  if (process.platform === "win32") {
    execFile("taskkill", ["/PID", String(child.pid), "/T", ...(signal === "SIGKILL" ? ["/F"] : [])], { windowsHide: true }, () => {});
    return;
  }
  try { child.kill(signal); } catch {}
}

/** Browser.getVersion over the fresh pipe: the first answer proves the pipe works. */
function handshake(transport: CdpTransport, exited: Promise<ChromeExit>, timeoutMs: number): Promise<BrowserVersion> {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (error: Error | null, version?: BrowserVersion) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(version!);
    };
    transport.onMessage((text) => {
      if (done || !text.startsWith(`{"id":${HANDSHAKE_ID},`)) return;
      try {
        const message = JSON.parse(text) as { id?: number; result?: BrowserVersion; error?: { message?: string } };
        if (message.id !== HANDSHAKE_ID) return;
        if (message.error || !message.result) finish(new Error(`Chrome refused its DevTools pipe: ${message.error?.message ?? "no answer"}`));
        else finish(null, message.result);
      } catch {}
    });
    transport.onClose((reason) => finish(new Error(`Chrome closed its DevTools pipe before answering (${reason}).`)));
    void exited.then((exit) => finish(new Error(`Chrome exited before answering (${exit.signal ?? `code ${exit.code}`}).`)));
    const timer = setTimeout(() => finish(new Error(`Chrome did not answer on its DevTools pipe within ${timeoutMs} ms.`)), timeoutMs);
    transport.send(JSON.stringify({ id: HANDSHAKE_ID, method: "Browser.getVersion", params: {} }));
  });
}

function linuxStartTime(pid: number): string | null {
  if (process.platform !== "linux") return null;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const afterComm = stat.lastIndexOf(")");
    if (afterComm < 0) return null;
    return stat.slice(afterComm + 2).split(" ")[19] ?? null;
  } catch {
    return null;
  }
}

/** Starts Chrome on --remote-debugging-pipe (fd 3 to Chrome, fd 4 back) and waits until it answers. */
export async function launchChrome(options: LaunchOptions): Promise<ChromeProcess> {
  const argv = chromeArgs({ ...options, smallShm: options.smallShm ?? devShmIsSmall() });
  const env = chromeEnv(options.env ?? process.env, {
    host: options.host,
    timezone: options.timezone ?? null,
    sandboxHelper: options.sandboxHelper ?? null,
    profileMarker: options.profileMarker ?? null,
  });
  const run = chromeCommand(options, argv, env);
  const seccomp = run.seccomp ? openSync(run.seccomp, "r") : null;
  const stdio: StdioOptions = ["ignore", "pipe", "pipe", "pipe", "pipe", ...seccomp === null ? [] : [seccomp]];
  let child: ChildProcess;
  try {
    child = spawnBotWork(() => spawn(run.command, run.args, { stdio, env: run.env, windowsHide: true }));
  } finally {
    if (seccomp !== null) closeSync(seccomp);
  }
  let output = "";
  const keep = (chunk: Buffer) => {
    output = (output + chunk.toString("utf8")).slice(-OUTPUT_LIMIT);
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  const exited = new Promise<ChromeExit>((resolve) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
    child.once("error", (error) => {
      keep(Buffer.from(`${error.message}\n`));
      resolve({ code: null, signal: null });
    });
  });
  const pid = child.pid;
  if (pid !== undefined) void exited.then(() => options.registry?.remove(pid));
  const transport = pipeTransport(child.stdio[3] as Writable, child.stdio[4] as Readable);
  let version: BrowserVersion;
  try {
    if (pid !== undefined) options.registry?.add({ pid, startTime: linuxStartTime(pid), userDataDir: options.userDataDir, ownerPid: process.pid, launchedAt: new Date().toISOString() });
    version = await handshake(transport, exited, options.handshakeTimeoutMs ?? 60_000);
  } catch (error) {
    killTree(child, "SIGKILL");
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 2_000))]);
    const diagnosis = await diagnoseLaunchFailure({ executable: options.executablePath, output, env }).catch(() => null);
    throw new ChromeLaunchError(diagnosis?.message ?? (error instanceof Error ? error.message : String(error)), output, diagnosis);
  }
  const wait = (ms: number) => Promise.race([exited, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
  const stop = async (graceMs: number): Promise<ChromeExit> => {
    const polite = await wait(graceMs);
    if (polite) return polite;
    // Chrome quits when its pipe closes.
    transport.close();
    const unpiped = await wait(2_000);
    if (unpiped) return unpiped;
    killTree(child, "SIGTERM");
    const terminated = await wait(2_000);
    if (terminated) return terminated;
    killTree(child, "SIGKILL");
    return exited;
  };
  const kill = async (): Promise<ChromeExit> => {
    killTree(child, "SIGKILL");
    return exited;
  };
  return {
    pid: pid!,
    argv,
    transport,
    version,
    exited,
    output: () => output,
    close: (graceMs = 5_000) => stop(graceMs),
    kill,
  };
}
