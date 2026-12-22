#!/usr/bin/env node
// Local developer environment doctor: checks Node, pnpm, native addons and local port availability.
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { promisify } from "node:util";
import { minimumNode, nodeAtLeast } from "./node-minimum.mjs";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const jsonMode = process.argv.includes("--json");

function probePort(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const server = createServer();
    server.unref();
    server.once("error", (error) => resolve({ free: false, code: error?.code ?? "EADDRINUSE" }));
    server.listen(port, host, () => server.close(() => resolve({ free: true })));
  });
}

async function checkBinary(cmd, args = ["--version"]) {
  try {
    const { stdout } = await execFileAsync(cmd, args, { timeout: 3000 });
    return { ok: true, version: stdout.trim().split(/\r?\n/)[0] ?? "" };
  } catch (error) {
    return { ok: false, error: error?.code ?? error?.message ?? "not found" };
  }
}

function checkModule(name) {
  try {
    require.resolve(name);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error?.code ?? error?.message ?? "missing" };
  }
}

async function main() {
  const checks = [];
  const add = (name, level, detail, hint = null) => checks.push({ name, level, detail, ...(hint ? { hint } : {}) });

  const minimum = minimumNode(), current = nodeAtLeast(process.versions.node, minimum);
  add(
    "node",
    current ? "ok" : "error",
    `v${process.versions.node}`,
    current ? null : `DmzBot requires Node >= ${minimum} (see package.json engines).`,
  );

  const pnpm = await checkBinary("pnpm", ["--version"]);
  add("pnpm", pnpm.ok ? "ok" : "error", pnpm.ok ? pnpm.version : String(pnpm.error), pnpm.ok ? null : "Install it with `npm install -g pnpm@10.33.0`.");

  for (const pkg of ["@duckdb/node-api", "@resvg/resvg-js", "esbuild"]) {
    const mod = checkModule(pkg);
    add(pkg, mod.ok ? "ok" : "warn", mod.ok ? "installed" : "missing", mod.ok ? null : "Run `pnpm install` to restore dependencies.");
  }

  const dmzPort = Number(process.env.DMZ_PORT) || 8799;
  const portProbe = await probePort(dmzPort);
  add(
    `port:${dmzPort}`,
    portProbe.free ? "ok" : "warn",
    portProbe.free ? "free on 127.0.0.1" : `in use (${portProbe.code})`,
    portProbe.free ? null : "Another DmzBot server may already be running; set DMZ_PORT to run a second instance.",
  );

  const hasError = checks.some((check) => check.level === "error");
  if (jsonMode) {
    console.log(JSON.stringify({ ok: !hasError, checks }, null, 2));
  } else {
    const icon = { ok: "[OK]  ", warn: "[WARN]", info: "[INFO]", error: "[FAIL]" };
    console.log("DmzBot Developer Doctor\n");
    for (const check of checks) {
      console.log(`${icon[check.level]} ${check.name.padEnd(20)} ${check.detail}`);
      if (check.hint) console.log(`       -> ${check.hint}`);
    }
  }
  process.exit(hasError ? 1 : 0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
