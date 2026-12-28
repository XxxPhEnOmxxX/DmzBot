// The one server it starts is `serve`; the rest starts none.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseArgs, serverEntry } from "./cli.ts";
import { serveReadyTimeoutMs } from "./headless/args.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { serverModeEnvironment } from "./testing/fixture-fetch.ts";
import { freePortBlock } from "./testing/ports.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));

describe("dmzbot command line", () => {
  it("parses serve and browser, and explains mistakes", () => {
    const serve = parseArgs(["serve", "--port", "9001", "--data-dir", "/tmp/x", "--label", "cab mini", "--public-url", "https://h/"], {});
    // --data-dir is resolved against the platform: C:\tmp\x on Windows.
    expect(serve).toMatchObject({ command: "serve", port: 9001, dataDir: resolve("/tmp/x"), label: "cab mini", publicUrl: "https://h" });
    expect(parseArgs(["serve"], { DMZ_PORT: "8123" })).toMatchObject({ command: "serve", port: 8123 });
    for (const words of [[], ["help"], ["--help"], ["-h"]]) expect(parseArgs(words, {})).toMatchObject({ command: "help" });
    for (const words of [["version"], ["--version"], ["-v"]]) expect(parseArgs(words, {})).toMatchObject({ command: "version" });
    expect(parseArgs(["serve", "--port"], {})).toEqual({ error: "--port needs a value" });
    expect(parseArgs(["serve", "--port", "70000"], {})).toEqual({ error: "--port must be 1-65535" });
    expect(parseArgs(["browser", "install", "--with-deps"], {})).toMatchObject({ command: "browser", browserAction: "install", withDeps: true });
    expect(parseArgs(["browser", "status"], {})).toMatchObject({ command: "browser", browserAction: "status" });
    expect(parseArgs(["browser"], {})).toEqual({ error: "browser needs an action: install or status" });
  });

  it("does not take the commands that were retired", () => {
    for (const gone of ["setup", "start", "service", "account", "pair", "sessions", "devices", "dance", "--port", "--no-open", "--local"])
      expect(parseArgs([gone], {})).toEqual({ error: `unknown command "${gone}"` });
  });

  it("serve refuses the flags that were retired", () => {
    for (const flag of ["--lan", "--tailscale", "--domain", "--no-pair", "--local", "--no-open", "--phone", "--tunnel", "--client", "--sentinel", "--json", "--bogus"])
      expect(parseArgs(["serve", flag], {})).toEqual({ error: `unknown argument "${flag}"` });
  });

  it("--public-url takes https only", () => {
    for (const url of ["mini.example", "http://192.168.1.20:8799", "http://bots.example.com", "https://"])
      expect(parseArgs(["serve", "--public-url", url], {})).toEqual({ error: "--public-url must be the https:// address people use" });
  });

  it("finds the server next to itself: bundled index.js in a package, the TypeScript source in a checkout", () => {
    const checkout = serverEntry(SERVER_DIR);
    expect(checkout.args[0]).toBe("--experimental-strip-types");
    expect(checkout.args[1]).toBe(join(SERVER_DIR, "index.ts"));
    expect(checkout.skillsDir).toBe(join(SERVER_DIR, "..", "skills"));
  });

  it("serve: starts the server, prints the route lines, and stops on SIGTERM", async () => {
    const home = mkdtempSync(join(tmpdir(), "dmz-cli-serve-"));
    const port = await freePortBlock([0, 1], 21000, 9000);
    const child = spawn(process.execPath, ["--experimental-strip-types", join(SERVER_DIR, "dmzbot.ts"), "serve", "--port", String(port), "--data-dir", join(home, "data"), "--label", "cli test", "--public-url", "https://mini.example"], {
      cwd: join(SERVER_DIR, ".."),
      env: { ...serverModeEnvironment(process.env), ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}), PATH: process.env.PATH ?? "", HOME: home, USERPROFILE: home, DMZ_WEBHOOK_PORT: String(port + 1), DMZ_BROWSER_CONNECTION: join(home, "browser-connection.json") },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (c) => (out += String(c)));
    child.stderr.on("data", (c) => (out += String(c)));
    try {
      const deadline = Date.now() + 60_000;
      while (!out.includes("Address ") && Date.now() < deadline && child.exitCode === null) await new Promise((r) => setTimeout(r, 200));
      expect(out).toContain('server "cli test"');
      expect(out).toContain("Address  https://mini.example");
      expect(out, "no pairing code is printed any more").not.toMatch(/Pairing code|pair#code|dmzbot pair/);
      expect(out).not.toContain("Ctrl+C");
      const descriptor: any = await (await fetch(`http://127.0.0.1:${port}/.well-known/dmzbot/environment`)).json();
      expect(descriptor.label).toBe("cli test");
    } finally {
      child.kill("SIGTERM");
      await waitForExit(child, { signal: "SIGTERM" });
      await removeTempDir(home);
    }
    let dead = false;
    try {
      await fetch(`http://127.0.0.1:${port}/api/health`);
    } catch {
      dead = true;
    }
    expect(dead).toBe(true);
  }, 90_000);
});

describe("serve readiness wait", () => {
  it("defaults to a minute, honors DMZ_SERVE_READY_TIMEOUT_MS, and keeps the default on a bad value", () => {
    expect(serveReadyTimeoutMs({})).toBe(60_000);
    expect(serveReadyTimeoutMs({ DMZ_SERVE_READY_TIMEOUT_MS: "10m" })).toBe(600_000);
    expect(serveReadyTimeoutMs({ DMZ_SERVE_READY_TIMEOUT_MS: "nonsense" })).toBe(60_000);
    expect(serveReadyTimeoutMs({ DMZ_SERVE_READY_TIMEOUT_MS: "1s" })).toBe(60_000);
    expect(serveReadyTimeoutMs({ DMZ_SERVE_READY_TIMEOUT_MS: "  5m " })).toBe(300_000);
    expect(serveReadyTimeoutMs({ DMZ_SERVE_READY_TIMEOUT_MS: "120000" })).toBe(120_000);
    expect(serveReadyTimeoutMs({ DMZ_SERVE_READY_TIMEOUT_MS: "90" })).toBe(60_000);
  });
});
