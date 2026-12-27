// deploy/health.sh, the host's watch on the server's healthcheck (2026-12-27-72): Compose restarts only a process that
// ends, so the host restarts a server that stays up as unhealthy. Docker is a stand-in that notes what it is asked.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = join(import.meta.dirname, "..", "..", "deploy", "health.sh");
const posix = process.platform !== "win32";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();

/** Docker as Compose answers it: `ps -a` also lists a container `compose run` left behind, `ps` only the service's running one. */
function watch(container: { status?: string; health?: string; startedAgo?: number } | null, lockPid?: number) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-health-"));
  dirs.push(dir);
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const log = join(dir, "docker.log");
  const found = container && `${container.status ?? "running"} ${container.health ?? "unhealthy"} ${ago(container.startedAgo ?? 3600)}`;
  writeFileSync(join(bin, "docker"), `#!/bin/sh
echo "$*" >> "${log}"
case "$*" in
  "compose ps -aq dmz") echo dmz-run-1${found ? "; echo dmz-1" : ""} ;;
  "compose ps -q dmz") ${found && container?.status !== "exited" ? "echo dmz-1" : ":"} ;;
  "inspect"*dmz-run-1) echo "exited none ${ago(3600)}" ;;
  inspect*) echo "${found ?? ""}" ;;
esac
`);
  chmodSync(join(bin, "docker"), 0o755);
  if (lockPid !== undefined) {
    mkdirSync(join(dir, ".update", "lock"), { recursive: true });
    writeFileSync(join(dir, ".update", "lock", "pid"), `${lockPid}\n`);
  }
  const result = spawnSync("sh", [SCRIPT, "--dir", dir], { encoding: "utf8", env: { PATH: `${bin}:/usr/bin:/bin` }, timeout: 30_000 });
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
  return { ...result, restarts: calls.filter((call) => call.startsWith("restart ")) };
}

describe.skipIf(!posix)("deploy/health.sh", () => {
  it("is plain POSIX sh", () => {
    expect(spawnSync("sh", ["-n", SCRIPT]).status).toBe(0);
  });

  it("restarts a server that is up and unhealthy, and says so", () => {
    const result = watch({});
    expect(result.status, result.stderr).toBe(0);
    expect(result.restarts).toEqual(["restart dmz-1"]);
    expect(result.stdout).toContain("unhealthy");
  });

  it("leaves a healthy or starting server alone", () => {
    for (const health of ["healthy", "starting", "none"]) expect(watch({ health }).restarts, health).toEqual([]);
  });

  it("leaves a stopped server alone, whatever its last health was", () => {
    expect(watch({ status: "exited" }).restarts).toEqual([]);
    expect(watch(null).restarts).toEqual([]);
  });

  it("gives a server that started less than five minutes ago the time to come up", () => {
    expect(watch({ startedAgo: 120 }).restarts).toEqual([]);
    expect(watch({ startedAgo: 400 }).restarts).toEqual(["restart dmz-1"]);
  });

  it("does not touch a server an update is working on, and ignores a lock whose update is gone", () => {
    expect(watch({}, process.pid).restarts).toEqual([]);
    expect(watch({}, 2 ** 22 + 1).restarts).toEqual(["restart dmz-1"]);
  });
});
