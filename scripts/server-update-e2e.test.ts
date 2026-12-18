import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = join(import.meta.dirname, "..");
const e2e = readFileSync(join(ROOT, "deploy", "e2e", "update.sh"), "utf8");
const installer = readFileSync(join(ROOT, "deploy", "install.sh"), "utf8");
const workflow = readFileSync(join(ROOT, ".github", "workflows", "server-update-e2e.yml"), "utf8");

/** The compose file a script writes through the quoted heredoc that `opener` starts: its text, as written. */
function composeIn(script: string, opener: string): any {
  const at = script.indexOf(opener);
  expect(at, `no ${opener}`).toBeGreaterThan(-1);
  const body = script.slice(script.indexOf("\n", at) + 1);
  const end = body.indexOf("\nCOMPOSE\n");
  expect(end, `no end to ${opener}`).toBeGreaterThan(-1);
  return parse(body.slice(0, end));
}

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

  // Only the workflow, with Docker, runs the stand-in; here it is held to what the installer writes, wherever update.sh
  // and the server meet: the server makes its socket in the edge volume (as USER dmzbot, so the volume's mode matters),
  // and update.sh and the healthcheck ask there (Q235).
  it("stands in for the installer's compose.yaml with the same edge volume, socket, mode and healthcheck", () => {
    const written = composeIn(installer, `write_file "$INSTALL_DIR/compose.yaml" <<'COMPOSE'`);
    const standIn = composeIn(e2e, `cat >"$DIR/compose.yaml" <<'COMPOSE'`);
    expect(written.volumes.edge.driver_opts).toEqual({ type: "tmpfs", device: "tmpfs", o: "mode=1777,size=1m" });
    expect(standIn.volumes.edge).toEqual(written.volumes.edge);
    expect(written.services.dmz.volumes).toContain("edge:/run/dmzbot");
    expect(standIn.services.dmz.volumes).toContain("edge:/run/dmzbot");
    for (const name of ["DMZ_TUNNEL_SOCKET", "DMZ_MODE"]) {
      expect(written.services.dmz.environment[name], name).toEqual(expect.any(String));
      expect(standIn.services.dmz.environment[name], name).toBe(written.services.dmz.environment[name]);
    }
    expect(written.services.dmz.healthcheck.test).toEqual(expect.arrayContaining(["CMD-SHELL"]));
    expect(standIn.services.dmz.healthcheck.test).toEqual(written.services.dmz.healthcheck.test);
  });

  // The installer's Caddy is in the host's network (it sees each client's address), and nothing is published. The stand-in
  // in the other direction (ports on the server, Caddy in its network) was the old design, which the real compose no longer is.
  it("has its stand-in's edge as the installer has it: in the host's network, nothing published", () => {
    const written = composeIn(installer, `write_file "$INSTALL_DIR/compose.yaml" <<'COMPOSE'`);
    const standIn = composeIn(e2e, `cat >"$DIR/compose.yaml" <<'COMPOSE'`);
    expect(written.services.caddy.network_mode).toBe("host");
    expect(standIn.services.caddy.network_mode).toBe("host");
    for (const compose of [written, standIn]) {
      expect(compose.services.caddy.ports).toBeUndefined();
      expect(compose.services.dmz.ports).toBeUndefined();
    }
  });

  // `compose up` was run with its output thrown away, and a failure said only "compose up".
  it("shows what compose said when it cannot start the install", () => {
    const line = e2e.split("\n").find((text) => text.includes("docker compose up -d --no-build")) ?? "";
    expect(line).not.toContain(">/dev/null 2>&1");
    expect(e2e).toContain("compose_up_out");
    expect(e2e).toMatch(/fail "compose up: \$\(tail -n 30/);
    expect(e2e).toContain("docker compose ps -a");
  });

  // update.sh checks the signature of the image it moves to, with no way around (deploy/lib/verify.sh): the e2e goes through that
  // check with a stand-in for cosign and a copy of the checker that differs in two lines (deploy/e2e/signing.sh), never around it.
  it("goes through the signature check: it signs what it moves to, and shows that an unsigned image and a wrongly signed one are refused", () => {
    expect(e2e).toContain('. "$ROOT/deploy/e2e/signing.sh"');
    expect(e2e).toContain('e2e_patched_verify "$DIR/lib/verify.sh"');
    expect(e2e).toContain('install -m 755 "$E2E_COSIGN_DIR/cosign" "$DIR/bin/cosign"');
    expect(e2e).toContain("/etc/dmzbot/ghcr-token");
    for (const signed of ['e2e_sign "$REPO:v$FROM" "$FROM"', 'e2e_sign "$REPO:v$TO" "$TO"', 'e2e_sign "$REPO:v$BROKEN" "$BROKEN"']) expect(e2e).toContain(signed);
    expect(e2e).toContain('e2e_sign "$REPO:v$MISSIGNED" 0.0.99');
    expect(e2e).not.toContain('e2e_sign "$REPO:v$UNSIGNED"');
    expect(e2e).toContain("is not signed by this repository's docker.yml at v$tag");
    expect(e2e).toContain("--certificate-identity $(e2e_identity");
    expect(e2e).toContain("--certificate-oidc-issuer $E2E_ISSUER");
    // No image moves by a name update.sh could not verify: the broken version is in the registry and signed like the others.
    expect(e2e).not.toContain("dmz-e2e-broken");
    expect(e2e).not.toMatch(/DMZ_[A-Z_]*(VERIFY|COSIGN|SIGNATURE)[A-Z_]*=/);
  });

  it("is run, and shellchecked, for the files that make the signature check", () => {
    const parsedWorkflow = parse(workflow) as { on: { pull_request: { paths: string[] } }; jobs: { e2e: { steps: Array<{ name?: string; run?: string }> } } };
    for (const path of ["deploy/e2e/signing.sh", "deploy/e2e/test-cosign.sh", "deploy/lib/**", "deploy/e2e/update.sh"]) expect(parsedWorkflow.on.pull_request.paths, path).toContain(path);
    const shellcheck = parsedWorkflow.jobs.e2e.steps.find((candidate) => candidate.name === "shellcheck")?.run ?? "";
    for (const file of ["deploy/lib/verify.sh", "deploy/e2e/update.sh", "deploy/e2e/signing.sh", "deploy/e2e/test-cosign.sh"]) expect(shellcheck, file).toContain(file);
    expect(shellcheck).toMatch(/^shellcheck -x /);
  });

  // The checkout layout runs deploy/docker-compose.yml, whose caddy service has no DOMAIN (the Caddyfile is written from the
  // template with the values in it); a stand-in that asked for {$DOMAIN} got an empty site address there and Caddy never ran.
  it("gives its stand-in Caddyfile a literal domain, because the checkout compose passes none to Caddy", () => {
    const compose = parse(readFileSync(join(ROOT, "deploy", "docker-compose.yml"), "utf8")) as { services: { caddy: { environment?: unknown } } };
    expect(compose.services.caddy.environment).toBeUndefined();
    const standIn = e2e.split("\n").find((line) => line.startsWith("edge_stand_in()")) ?? "";
    expect(standIn).toContain("respond");
    expect(standIn).not.toContain("{$");
  });
});
