import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const PACK = join(ROOT, "scripts", "pack-deploy.sh");
const posix = process.platform !== "win32";

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function pack(version: string, env: Record<string, string> = {}) {
  const out = mkdtempSync(join(tmpdir(), "dmz-deploy-package-"));
  temporaryDirectories.push(out);
  const result = spawnSync("bash", [PACK, version, out], { cwd: ROOT, env: { PATH: process.env.PATH!, ...env }, encoding: "utf8" });
  return { out, result, archive: join(out, `dmzbot-deploy-${version}.tar.gz`) };
}

/** Each entry of the archive: its mode, owner and path, as GNU tar lists them. */
function entries(archive: string) {
  const listed = spawnSync("tar", ["--numeric-owner", "-tvzf", archive], { encoding: "utf8" });
  expect(listed.status, listed.stderr).toBe(0);
  return listed.stdout.trim().split("\n").map((line) => {
    const [mode, owner, , , , ...rest] = line.split(/\s+/);
    return { mode: mode!, owner: owner!, path: rest.join(" ") };
  });
}

// The release's provisioning package (2026-12-12-09, Task 4): what a company's VM runs, and nothing it does not.
describe.skipIf(!posix)("the provisioning package", () => {
  it("holds every file the installer fetches, under one folder named for the version", () => {
    const { result, archive } = pack("1.2.3");
    expect(result.status, result.stderr).toBe(0);
    const files = entries(archive).filter((entry) => !entry.mode.startsWith("d")).map((entry) => entry.path);
    for (const file of files) expect(file.startsWith("dmzbot-deploy-1.2.3/"), file).toBe(true);
    const inside = files.map((file) => file.slice("dmzbot-deploy-1.2.3/".length));
    const install = readFileSync(join(ROOT, "deploy", "install.sh"), "utf8");
    const fetched = [...install.matchAll(/\bfetch deploy\/(\S+)/g)].map((match) => match[1]!);
    expect(fetched).toContain("update.sh");
    const profiles = readdirSync(join(ROOT, "deploy", "box", "profiles")).map((name) => `box/profiles/${name}`);
    expect(profiles.length).toBeGreaterThan(0);
    for (const file of ["install.sh", "backup.sh", "restore.sh", ...fetched, ...profiles]) expect(inside, file).toContain(file);
  });

  // E5 (Q333): Podman, the local stack and the root compose file leave at step 5.2 of 2026-12-14-26; the VM pulls the
  // Caddy image, so its build sources stay behind too.
  it("leaves out Podman, the local stack, the tests, Fly, the root compose file and the Caddy image's sources", () => {
    const { result, archive } = pack("1.2.3");
    expect(result.status, result.stderr).toBe(0);
    const inside = entries(archive).map((entry) => entry.path.slice("dmzbot-deploy-1.2.3/".length));
    for (const path of inside) {
      expect(path, path).not.toMatch(/^(podman|local|e2e|fly)(\/|$)/);
      expect(path, path).not.toMatch(/(^|\/)(compose\.yaml|Dockerfile|go\.mod|go\.sum|main\.go|\.env.*)$/);
    }
  });

  it("keeps the scripts runnable and every other file plain, owned by nobody in particular", () => {
    const { result, archive } = pack("1.2.3");
    expect(result.status, result.stderr).toBe(0);
    for (const entry of entries(archive)) {
      expect(entry.owner, entry.path).toBe("0/0");
      if (entry.mode.startsWith("d")) continue;
      expect(entry.mode, entry.path).toBe(entry.path.endsWith(".sh") ? "-rwxr-xr-x" : "-rw-r--r--");
    }
  });

  // The release lists the package in SHA256SUMS.txt and signs it, so a rebuild of the same commit gives the same bytes.
  it("gives the same bytes for the same commit, whenever it is built", () => {
    const first = pack("1.2.3");
    const second = pack("1.2.3");
    expect(first.result.status, first.result.stderr).toBe(0);
    const sum = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
    expect(sum(second.archive)).toBe(sum(first.archive));
  });

  it.each(["", "v1.2.3", "1.2", "1.2.3 ", "../1.2.3", "1.2.3/x"])("refuses a version that is not one: %j", (version) => {
    const { out, result } = pack(version);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/version/i);
    expect(readdirSync(out)).toEqual([]);
  });

  it("takes a prerelease version", () => {
    const { result, archive } = pack("1.2.3-rc.1");
    expect(result.status, result.stderr).toBe(0);
    expect(entries(archive).some((entry) => entry.path === "dmzbot-deploy-1.2.3-rc.1/install.sh")).toBe(true);
  });
});
