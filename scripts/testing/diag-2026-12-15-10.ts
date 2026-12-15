// Diagnosis only (2026-12-15-10), closed without merge: why agent-browser 0.45.0 on Windows cannot start Chrome through
// DMZ's windowless launcher ("Chrome exited early (exit code: 1) without writing DevToolsActivePort"). Each case runs once
// and prints what happened; the script never fails on a case. Windows only.
// Usage: node scripts/testing/diag-2026-12-15-10.ts
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildWindowsLauncher, windowsLauncherArguments, windowsLauncherPath, writeLauncher, type LauncherSettings } from "../../server/browser/chrome/wrapper.ts";
import { ensureUiBrowser } from "./control-dmz-ui.ts";

if (process.platform !== "win32") throw new Error("this diagnosis runs on Windows only");
const root = mkdtempSync(join(tmpdir(), "dmz-diag-1510-"));
const print = (line: string) => console.log(line);
const clip = (text: string) => (text.length > 2_000 ? `${text.slice(0, 2_000)}…` : text).trim();

// A copy of the launcher in server/browser/chrome/wrapper.ts that notes each step, and the exception its catch hides, in
// the file DMZ_DIAG_LOG names.
const DIAG_LAUNCHER = String.raw`
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;

public static class ChromeLauncher {
  static void Note(string text) {
    try {
      string log = Environment.GetEnvironmentVariable("DMZ_DIAG_LOG");
      if (!string.IsNullOrEmpty(log)) File.AppendAllText(log, DateTime.UtcNow.ToString("o") + " " + text + "\r\n");
    } catch (Exception) {}
  }
  public static int Main() {
    Note("started; command line: " + Environment.CommandLine);
    try {
      string line = Environment.CommandLine;
      int end = line.Length > 0 && line[0] == '"' ? line.IndexOf('"', 1) + 1 : line.IndexOf(' ');
      string passed = end > 0 ? line.Substring(end).Trim() : "";
      if (passed.Length == 0) { Note("no arguments"); return 0; }
      string location = Assembly.GetExecutingAssembly().Location;
      Note("location: " + location);
      string folder = Path.GetDirectoryName(location);
      Note("folder: " + folder);
      string[] lines = File.ReadAllLines(Path.Combine(folder, "chrome-launcher.args"), Encoding.UTF8);
      Note("argument lines: " + lines.Length);
      StringBuilder arguments = new StringBuilder(passed);
      for (int index = 1; index < lines.Length; index++) {
        string flag = lines[index];
        if (flag.Length == 0) continue;
        arguments.Append(" \"").Append(flag).Append('\\', flag.Length - flag.TrimEnd('\\').Length).Append('"');
      }
      ProcessStartInfo start = new ProcessStartInfo(lines[0], arguments.ToString());
      start.UseShellExecute = false;
      Note("starting " + lines[0]);
      using (Process chrome = Process.Start(start)) {
        Note("chrome pid " + chrome.Id);
        chrome.WaitForExit();
        Note("chrome exit code " + chrome.ExitCode);
        return chrome.ExitCode;
      }
    } catch (Exception error) {
      Note("exception: " + error.ToString());
      return 1;
    }
  }
}
`.replaceAll("\r\n", "\n").trimStart();

function run(file: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number): Promise<{ code: number | string | null; out: string }> {
  return new Promise((done) => {
    execFile(file, args, { env, encoding: "utf8", timeout: timeoutMs, windowsHide: true }, (error, stdout, stderr) => {
      const code = error ? ((error as { code?: number | string }).code ?? "error") : 0;
      done({ code, out: clip(`${stdout}\n${stderr}`) });
    });
  });
}

async function buildDiagLauncher(folder: string): Promise<string> {
  mkdirSync(folder, { recursive: true });
  const path = join(folder, "diag-launcher.exe");
  const powershell = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const built = await run(powershell, ["-NoProfile", "-NonInteractive", "-Command", "Add-Type -TypeDefinition $env:DMZ_LAUNCHER_SOURCE -OutputAssembly $env:DMZ_LAUNCHER_PATH -OutputType WindowsApplication"],
    { ...process.env, DMZ_LAUNCHER_SOURCE: DIAG_LAUNCHER, DMZ_LAUNCHER_PATH: path }, 120_000);
  if (!existsSync(path)) throw new Error(`the diagnostic launcher did not build (${built.code}): ${built.out}`);
  return path;
}

/** agent-browser opens `url` in a new session on `executable`, as a bot's first open does, then closes it. */
async function agentBrowserOpens(name: string, engine: string, executable: string, url: string, extra: Record<string, string>): Promise<void> {
  const session = `diag1510-${name}`;
  const env: NodeJS.ProcessEnv = { ...process.env, AGENT_BROWSER_SESSION: session, AGENT_BROWSER_EXECUTABLE_PATH: executable, AGENT_BROWSER_NO_VERSION_CHECK: "1", ...extra };
  const started = Date.now();
  const opened = await run(engine, ["open", url], env, 120_000);
  const title = opened.code === 0 ? await run(engine, ["get", "title"], env, 30_000) : null;
  print(`[${name}] open exit ${opened.code} in ${Date.now() - started} ms\n${opened.out}${title ? `\n[${name}] title (exit ${title.code}): ${title.out}` : ""}`);
  const closed = await run(engine, ["close"], env, 30_000);
  print(`[${name}] close exit ${closed.code}`);
}

/** The launcher run by Node with the flags agent-browser passes: does Chrome write DevToolsActivePort? */
async function launcherWritesPort(name: string, executable: string, env: NodeJS.ProcessEnv): Promise<void> {
  const profile = mkdtempSync(join(root, `profile-${name}-`));
  const args = ["--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "--headless=new", `--user-data-dir=${profile}`, "about:blank"];
  let exited: string | null = null;
  let child;
  try {
    child = spawn(executable, args, { env, stdio: "ignore", windowsHide: true });
  } catch (error) {
    print(`[${name}] spawn threw: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  child.on("error", (error) => { exited = `spawn error: ${error.message}`; });
  child.on("exit", (code) => { exited ??= `exited with ${code}`; });
  const deadline = Date.now() + 30_000;
  const port = join(profile, "DevToolsActivePort");
  while (Date.now() < deadline && !existsSync(port) && exited === null) await new Promise((done) => setTimeout(done, 250));
  print(`[${name}] ${existsSync(port) ? `DevToolsActivePort written (${readFileSync(port, "utf8").split("\n")[0]})` : "no DevToolsActivePort"}; launcher ${exited ?? "still running"}`);
  if (child.pid) await run("taskkill", ["/T", "/F", "/PID", String(child.pid)], process.env, 15_000);
}

function noted(name: string, log: string): void {
  print(`[${name}] diagnostic launcher log:\n${existsSync(log) ? clip(readFileSync(log, "utf8")) : "(no log: the launcher never ran its Main)"}`);
}

async function main(): Promise<void> {
  const { binary: engine, chrome } = await ensureUiBrowser(process.env, print);
  if (!chrome) throw new Error("no Chrome for Testing under the tools directory");
  const version = await run(engine, ["--version"], process.env, 30_000);
  print(`agent-browser ${engine} (${version.out}); Chrome ${chrome}`);

  const server = createServer((_request, response) => response.end("<!doctype html><title>diag ok</title><p>ok</p>"));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

  // DMZ's own launcher, as ChromeLauncher builds and writes it.
  const dataDir = join(root, "data");
  const launcher = windowsLauncherPath(dataDir);
  const settings: LauncherSettings = { chrome, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36", screen: { width: 1920, height: 1080 } };
  await buildWindowsLauncher(launcher);
  writeLauncher(launcher, settings, "win32");
  print(`DMZ launcher ${launcher}`);

  // The same steps, noting each one.
  const diagFolder = join(root, "diag");
  const diag = await buildDiagLauncher(diagFolder);
  writeFileSync(join(diagFolder, "chrome-launcher.args"), windowsLauncherArguments(settings));
  print(`diagnostic launcher ${diag}`);

  const steps: Array<[string, () => Promise<void>]> = [
    ["1-direct-headless", () => agentBrowserOpens("1-direct-headless", engine, chrome, url, {})],
    ["2-launcher-headless", () => agentBrowserOpens("2-launcher-headless", engine, launcher, url, {})],
    ["3-launcher-headed", () => agentBrowserOpens("3-launcher-headed", engine, launcher, url, { AGENT_BROWSER_HEADED: "1" })],
    ["4a-node-plain-path", () => launcherWritesPort("4a-node-plain-path", launcher, process.env)],
    ["4b-node-verbatim-path", () => launcherWritesPort("4b-node-verbatim-path", `\\\\?\\${launcher}`, process.env)],
    ["4c-node-diag-verbatim-path", async () => {
      const log = join(root, "4c.log");
      await launcherWritesPort("4c-node-diag-verbatim-path", `\\\\?\\${diag}`, { ...process.env, DMZ_DIAG_LOG: log });
      noted("4c-node-diag-verbatim-path", log);
    }],
    ["5a-diag-headless", async () => {
      const log = join(root, "5a.log");
      await agentBrowserOpens("5a-diag-headless", engine, diag, url, { DMZ_DIAG_LOG: log });
      noted("5a-diag-headless", log);
    }],
    ["5b-diag-headed", async () => {
      const log = join(root, "5b.log");
      await agentBrowserOpens("5b-diag-headed", engine, diag, url, { DMZ_DIAG_LOG: log, AGENT_BROWSER_HEADED: "1" });
      noted("5b-diag-headed", log);
    }],
  ];
  for (const [name, step] of steps) {
    print(`\n=== ${name}`);
    try { await step(); } catch (error) { print(`[${name}] failed to run: ${error instanceof Error ? error.stack ?? error.message : String(error)}`); }
  }
  server.close();
}

await main();
