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
});
