import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parse } from "yaml";

const SCRIPT = join(import.meta.dirname, "smoke-ports.sh");
const workflow = parse(readFileSync(join(import.meta.dirname, "..", ".github", "workflows", "docker.yml"), "utf8"));
const CADDYFILE = "# written\n{\n\tadmin off\n}\n\nlocalhost {\n\trespond ok\n}\n";
const work = mkdtempSync(join(tmpdir(), "dmz-smoke-ports-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

// An `ss` that lists, for each port, the local addresses given.
function run(listening: Record<string, string[]>, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(work, "run-"));
  const lines = Object.entries(listening)
    .map(([port, addresses]) => `  *":${port}") ${addresses.map((address) => `echo 'LISTEN 0 4096 ${address}:${port} 0.0.0.0:*'`).join("; ")} ;;`)
    .join("\n");
  writeFileSync(join(dir, "ss"), `#!/bin/sh\ncase "$2" in\n${lines}\n  *) ;;\nesac\n`);
  chmodSync(join(dir, "ss"), 0o755);
  writeFileSync(join(dir, "Caddyfile"), CADDYFILE);
  const result = spawnSync("bash", [SCRIPT, join(dir, "Caddyfile")], {
    encoding: "utf8",
    env: { PATH: `${dir}${delimiter}${process.env.PATH}`, GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted", ...env },
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}`, caddyfile: readFileSync(join(dir, "Caddyfile"), "utf8") };
}

describe.skipIf(process.platform === "win32")("the image smoke on a runner that holds port 80 or 443", () => {
  it("leaves the Caddyfile alone when both ports are free", () => {
    expect(run({})).toEqual({ status: 0, out: "", caddyfile: CADDYFILE });
  });

  it("leaves it alone off GitHub's hosted runners", () => {
    expect(run({ 443: ["127.0.0.2"] }, { RUNNER_ENVIRONMENT: "self-hosted" })).toEqual({ status: 0, out: "", caddyfile: CADDYFILE });
  });

  it.each(["80", "443"])("keeps Caddy on 127.0.0.1, with a warning, when another address holds port %s", (port) => {
    const result = run({ [port]: ["127.0.0.2"] });
    expect(result.status).toBe(0);
    expect(result.out).toContain(`::warning::`);
    expect(result.out).toContain(`127.0.0.2:${port}`);
    expect(result.caddyfile).toBe(CADDYFILE.replace("{\n", "{\n\tdefault_bind 127.0.0.1\n"));
  });

  it.each(["0.0.0.0", "*", "[::]", "127.0.0.1", "[::1]", "[::ffff:127.0.0.1]"])("fails, naming the listener, when %s holds the port", (address) => {
    const result = run({ 80: ["127.0.0.2"], 443: [address] });
    expect(result.status).toBe(1);
    expect(result.out).toContain(`::error::`);
    expect(result.out).toContain(`LISTEN 0 4096 ${address}:443 0.0.0.0:*`);
    expect(result.caddyfile).toBe(CADDYFILE);
  });

  it("is asked by docker.yml between the Caddyfile's writing and the stack's start, and runs when it changes", () => {
    const step = workflow.jobs["build-and-smoke"].steps.find((s: { name?: string }) => s.name?.startsWith("Run the tenant stack")).run as string;
    const asked = step.indexOf("bash scripts/smoke-ports.sh deploy/Caddyfile");
    expect(asked).toBeGreaterThan(step.indexOf("caddyfile_write "));
    expect(asked).toBeLessThan(step.indexOf("up -d --no-build"));
    expect(step).toMatch(/^bash scripts\/smoke-ports\.sh deploy\/Caddyfile$/m);
    expect(workflow.on.pull_request.paths).toContain("scripts/smoke-ports.sh");
  });
});
