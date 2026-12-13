import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const e2e = readFileSync(join(ROOT, "deploy", "e2e", "update.sh"), "utf8");
const workflow = readFileSync(join(ROOT, ".github", "workflows", "server-update-e2e.yml"), "utf8");

describe("the update e2e", () => {
  it("never pulls a published image: the script takes its repository from the workflow", () => {
    expect(e2e).not.toContain("ghcr.io");
    expect(e2e).toContain('if [ -z "${E2E_REPO:-}" ]; then');
    expect(e2e).toMatch(/FAILED: E2E_REPO\b/);
    expect(e2e).toContain('REPO=$E2E_REPO');
  });

  it("builds this checkout's image, pushes the two versions to a local registry and hands the script its repository", () => {
    expect(workflow).toContain("registry:2");
    expect(workflow).toContain("127.0.0.1:5000:5000");
    expect(workflow).toContain("docker build");
    for (const version of ["0.1.150", "0.1.151"]) {
      expect(workflow).toContain(`localhost:5000/dmzbot:v${version}`);
    }
    expect(workflow).toContain("ENV DMZ_APP_VERSION=");
    expect(workflow).toContain("LABEL org.opencontainers.image.version=");
    expect(workflow).toContain("E2E_REPO=localhost:5000/dmzbot");
    expect(workflow).not.toContain("ghcr.io");
  });
});
