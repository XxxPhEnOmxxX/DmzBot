import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../deploy/update-npm.sh", import.meta.url));
const posix = process.platform !== "win32";

describe.skipIf(!posix)("deploy/update-npm.sh", () => {
  it("answers --help, and refuses an unknown option, with no stable channel named", () => {
    const env = { PATH: "/usr/bin:/bin" };
    const help = spawnSync("bash", [SCRIPT, "--help"], { encoding: "utf8", env });
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toContain("Usage: sudo ./deploy/update-npm.sh [--rollback]");
    const unknown = spawnSync("bash", [SCRIPT, "--nope"], { encoding: "utf8", env });
    expect(unknown.stderr).toContain("Unknown option: --nope");
  });

  it("refuses to update before it does anything else: no tool is run, no state is made, nothing is fetched", () => {
    // Whoever runs it (root or not), with a stable channel named and bash tracing every command it runs.
    const env = { PATH: "/usr/bin:/bin", DMZ_STABLE_URL: "https://127.0.0.1:9/stable.json" };
    const run = spawnSync("bash", ["-x", SCRIPT], { encoding: "utf8", env });
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/isn't published on npm/);
    expect(run.stderr).not.toMatch(/npm install/);
    // Only commands count: the variables set at the top are not actions.
    expect(run.stderr).not.toMatch(/^\++ (systemctl|flock|curl|jq|runuser|getent|mountpoint|mktemp|install|mkdir|stat|npm|uname|command|test)\b/m);
  });

  it("still lets an interrupted update be rolled back: that restores what is on the machine and never installs", () => {
    const run = spawnSync("bash", ["-x", SCRIPT, "--rollback"], { encoding: "utf8", env: { PATH: "/usr/bin:/bin" } });
    expect(run.stderr).not.toMatch(/isn't published on npm/);
    expect(run.stderr).toMatch(/administrator shell|Required command|cgroup|state_dir|owned by root/);
  });
});
