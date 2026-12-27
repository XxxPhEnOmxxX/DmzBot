import { execFile, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parse } from "yaml";

import { createWebhookIngressHandler } from "../../server/webhook-ingress.ts";
import { WebhookManager } from "../../server/webhooks.ts";

// What the VM's e2e (deploy/e2e/run.sh, 2026-12-12-09 Task 8) is held to here, where only the GitHub runner can run it: that it
// goes by the installer's contract (a package, signed images, the owner's link, no pairing), that what it changes in the
// scripts it runs is exactly what it says, and that the workflow gives it what it needs.
const ROOT = join(import.meta.dirname, "..", "..");
const read = (...path: string[]) => readFileSync(join(ROOT, ...path), "utf8");
const run = read("deploy", "e2e", "run.sh");
const signing = read("deploy", "e2e", "signing.sh");
const cosign = read("deploy", "e2e", "test-cosign.sh");
const mailbox = read("deploy", "e2e", "mailbox.cjs");
const update = read("deploy", "e2e", "update.sh");
const installer = read("deploy", "install.sh");
const verify = read("deploy", "lib", "verify.sh");
const workflow = read(".github", "workflows", "server-installer.yml");
const parsed = parse(workflow) as { on: { pull_request: { paths: string[] } }; jobs: { e2e: { steps: Array<{ name?: string; run?: string; env?: Record<string, string> }> } } };
const code = (text: string) => text.split("\n").filter((line) => !/^\s*#/.test(line)).join("\n");
const posix = process.platform !== "win32";
const work = mkdtempSync(join(tmpdir(), "dmz-e2e-package-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("the e2e's contract with the VM", () => {
  // `command | grep -q` under pipefail fails when grep leaves at its first match and the command is still writing (SIGPIPE): a
  // race that took the 24.04 run down at the WAF's log. Only a finite file or a head -n 1 may be the left side.
  it("never pipes a command into grep -q: it reads the answer first", () => {
    // A pipe (not ||) into grep -q whose left side is not a plain read of a file: head -n 1 FILE, or grep ... FILE. (The one in a
    // container's healthcheck is the curl's one line, in the compose file the script writes.)
    const pipe = /(?<!\|)\| *(?:sudo )?grep -[a-zA-Z]*q/;
    const fileRead = /^\s*(?:if )?(?:! )?(?:sudo )?(?:head -n 1 "?\$[A-Za-z_{}]+[^|]*\| *grep|grep(?: -[a-zA-Z]+)* (?:'[^']*'|"[^"]*"|\S+) "?\$[A-Za-z_{}]+[^|]*\| *grep) -[a-zA-Z]*q/;
    for (const [name, text] of [["run.sh", run], ["update.sh", update]] as const) {
      const offenders = code(text).split("\n").filter((line) => pipe.test(line) && !fileRead.test(line) && !line.includes("CMD-SHELL"));
      expect(offenders, name).toEqual([]);
    }
  });

  it("proves the WAF's detection by lines the attack on the API added, and shows the log's end when there are none", () => {
    const step = run.slice(run.indexOf("the edge: HSTS, and the WAF by route"), run.indexOf("step \"the limit"));
    expect(step).toContain("caddy_log_lines");
    expect(step).toMatch(/before=\$\(caddy_log_lines\)/);
    expect(step).toMatch(/after=\$\(caddy_log_lines\)/);
    expect(step).toContain('"$after" -gt "$before"');
    expect(step).toContain("tail -n 15");
    expect(step.indexOf("before=$(caddy_log_lines)")).toBeLessThan(step.indexOf('"https://$DOMAIN/api/bots"'));
  });

  it("shows, when docker exec left no line in the audit log, what the host's audit says, to tell the runner from the product", () => {
    const step = run.slice(run.indexOf("the host keeps a record of docker exec"), run.indexOf("step \"the data's file system"));
    expect(step).toContain("audit_diagnosis");
    const diagnosis = run.slice(run.indexOf("audit_diagnosis() {"), run.indexOf("audit_diagnosis() {") + 3200);
    for (const word of ["systemctl status auditd", "journalctl -u auditd", "augenrules --load", "auditctl -s", "auditctl -l", "/var/log/audit/audit.log", "journalctl -k", "ps -o pid,comm,args -p", "command -v docker", "readlink -f", "grep -c dmzbot-docker /var/log/audit/audit.log", "-k dmzbot-probe", "-S execve"]) expect(diagnosis, word).toContain(word);
    // It runs when the log has no line, before the failure ends the run; the check itself stays.
    expect(step.indexOf("audit_diagnosis")).toBeLessThan(step.indexOf("docker exec left no line in the audit log"));
    expect(step).toContain("docker exec left no line in the audit log");
    // The rule loaded is not a record while the kernel's audit is off.
    expect(step).toContain("grep -qx 'enabled 1'");
    expect(step.indexOf("enabled 1")).toBeLessThan(step.indexOf("audit_rules=$(sudo auditctl -l)"));
  });

  // ausearch reads standard input, not the log, when its input is not a terminal: the e2e's run found no line for the key the log
  // held 315 times. The one command, with the file named, is what the installer says, the guide and the e2e use.
  it("reads the audit log by naming the file, the same command in the installer, the guides and the e2e", () => {
    const command = "ausearch -if /var/log/audit/audit.log -k dmzbot-docker -i";
    expect(installer).toContain(`(sudo ${command})`);
    expect(code(run)).toContain(`sudo ${command} -ts recent`);
    for (const file of [["docs", "deploy-vps.md"], ["apps", "docs", "content", "docs", "self-hosting", "deploy-vps.mdx"], ["docs", "verification", "company-install.md"]]) {
      expect(read(...file), file.join("/")).toContain(`sudo ${command}`);
    }
    for (const [name, text] of [["run.sh", code(run)], ["install.sh", code(installer)]]) expect(text.replace(command, ""), name).not.toMatch(/ausearch -k/);
  });

  // disk_level runs in a subshell: its body never reaches the caller, and the check read the last upload's answer instead.
  it("reads the disk's level once more before checking its percentage, not the last call's body", () => {
    const step = run.slice(run.indexOf("the data's file system: its ceiling"), run.indexOf("# ---- uninstall"));
    expect(step).toMatch(/wait_level warn\napi GET \/api\/server\/disk\nexpect 200[^\n]*\n\[ "\$\(jq -r \.usedPercent <<<"\$API_BODY"\)" -ge 80 \]/);
  });

  it("proves the edge's ports by the process that listens on them: Caddy's, in the host's network, of this install", () => {
    expect(run).toContain("ss -Hltnp");
    expect(run).toContain("{{.State.Pid}}");
    expect(run).toMatch(/for port in 80 443/);
    expect(run).toContain("Caddy of this install");
  });

  // The server's stream (server/index.ts, client.send("hello", …)) writes only `data:` lines: the first CI run waited for an
  // `event: hello` line that never comes, though the hello had arrived.
  it("recognises the stream's hello by its data frame, not by an event line the server does not write", () => {
    expect(run).toContain("grep -q '^data: {\"kind\":\"hello\"' \"$WORK/sse-body\"");
    expect(run).not.toContain("event: hello");
  });

  it("uses only the dmzbot commands the VM has, and no pairing", () => {
    const allowed = ["owner create", "owner recover", "identity audit verify", "token create", "doctor", "config backups", "config restore", "browser install", "browser status"];
    for (const [name, text] of [["run.sh", run], ["update.sh", update], ["signing.sh", signing]] as const) {
      const used = [...code(text).matchAll(/\bdmzbot (owner|identity|token|doctor|config|browser|pair|login|connect|access|devices|sessions|service|setup|start)\b( [a-z]+( [a-z]+)?)?/g)].map((found) => found[0].trim());
      for (const command of used) expect(allowed.some((ok) => command.startsWith(`dmzbot ${ok}`)), `${name} runs ${command}`).toBe(true);
    }
    for (const gone of ["pair-cli", "/api/auth/pair", "dmzbot pair", "DMZ_INSTALL_IMAGE", "OLD_IMAGE", "DMZ_INSTALL_GITHUB_TOKEN", "--no-sandbox", "DMZ_BOT_BOX=0"]) {
      expect(code(run), gone).not.toContain(gone);
    }
    expect(code(run)).toContain("dmzbot owner create --email");
    expect(code(run)).toContain("identity audit verify");
  });

  it("installs from the package, by version, with the token in a file, and never by an image of its own naming", () => {
    expect(code(run)).toContain('e2e_stage_package "$STAGE"');
    expect(code(run)).toContain('"DMZ_INSTALL_SOURCE=file://$STAGE"');
    expect(code(run)).toContain('"$STAGE/deploy/install.sh"');
    expect(code(run)).not.toContain('"$ROOT/deploy/install.sh"');
    expect(code(run)).toContain("--version");
    expect(code(run)).toContain('--ghcr-token-file "$GHCR_TOKEN_FILE"');
    expect(code(run)).toContain("--owner-email");
    expect(code(run)).toContain("--age-recipient");
    expect(code(run)).toContain("--smtp-url-file");
    // The checks that must find the DNS record missing run without the setting that skips it.
    expect(run).toMatch(/CHECK=\(.*\n.*--check --domain "\$DOMAIN" --version "\$V1"/);
  });

  it("refuses an image nobody signed, and pins the digests that were verified", () => {
    expect(run).toContain("is not signed by this repository's docker.yml at v$version");
    expect(run).toContain("so nothing was started");
    expect(run).toContain('[ "$(env_get DMZ_IMAGE)" = "$E2E_REPO@$server_digest" ]');
    expect(run).toContain('[ "$(env_get CADDY_IMAGE)" = "$E2E_REPO-caddy@$edge_digest" ]');
    expect(run).toContain("--certificate-identity $(e2e_identity");
    expect(run).toContain("--certificate-oidc-issuer $E2E_ISSUER");
    expect(run).toContain("asked for a signature again");
  });

  it("makes the owner by the link, with a code from a mailbox on the container's loopback, and keeps secrets out of arguments", () => {
    expect(code(run)).toContain('"https://$DOMAIN/configurar#"');
    for (const path of ["/api/identity/links/check", "/api/identity/setup", "/api/identity/setup/smtp", "/api/identity/setup/code", "/api/identity/sign-in"]) expect(run).toContain(path);
    expect(run).toContain("smtp://127.0.0.1:2525");
    expect(mailbox).toContain('.listen(2525, "127.0.0.1")');
    // The token, the code and the password go by the environment and standard input, never as an argument of jq or curl.
    expect(code(run)).not.toMatch(/--arg [a-z]+ "\$(TOKEN|CODE|OWNER_PASSWORD|LINK)"/);
    expect(code(run)).not.toMatch(/--data(-binary)? "?\$\{?(TOKEN|CODE|LINK)/);
    expect(code(run)).not.toMatch(/^\s*set -x|^\s*bash -x/m);
    expect(run).toContain("--data-binary @-");
    expect(run).toContain("__Host-dmz_session");
    expect(run).toContain("Path=/; HttpOnly; Secure; SameSite=Lax");
    expect(run).toContain("--cacert");
    expect(code(run)).not.toMatch(/curl[^\n]* -k\b|curl[^\n]* --insecure/);
  });

  it("tests the edge: the IP list in both families, the limit on writes, the WAF by route, HSTS, a forged X-Forwarded-For, the stream", () => {
    for (const word of ["--allowed-ips", "CLIENT4_OK", "CLIENT6_OK", "SERVER6", "403", "429 0", "X-Forwarded-For", "strict-transport-security", "--get --data-urlencode", "/hooks/e2e", "/api/identity/me", "text/event-stream", '^data: {"kind":"hello"', "/api/events"]) {
      expect(run, word).toContain(word);
    }
    // Only the identity's writes have the tight limit: reads are shown not to be stopped by it.
    expect(run).toContain("the limit on writes stopped a read");
  });

  it("proves the quota on the real file system, not by the test hook, which a release build does not have", () => {
    expect(run).toContain("DATA_QUOTA_GB=10");
    expect(run).toContain("fallocate");
    expect(run).toContain("/api/server/disk");
    expect(run).toContain("expect 507");
    expect(code(run)).not.toContain("DMZ_TEST_DISK_READING");
    for (const level of ["warn", "full", "ok"]) expect(run).toContain(`wait_level ${level}`);
  });

  it("does backup and restore with the host's scripts, the update with its way back, and the audit record", () => {
    for (const word of ['"$DIR/backup.sh"', '"$DIR/restore.sh"', "--identity-file -", "age-encryption.org/v1", "expect 401", "Every session was ended", "--rollback --yes", "auditctl -l", "ausearch -if /var/log/audit/audit.log -k dmzbot-docker", "MaxRetentionSec=180day"]) {
      expect(run, word).toContain(word);
    }
    expect(code(run)).not.toContain("tar -czf");
  });

  it("keeps the CI host's port handling as the main branch has it", () => {
    for (const word of ["STOPPED_UNITS=()", 'HOST_KEEPS_PORT=""', "start_stopped_units() {", "free_the_ports() {", "egress-outbound-proxy", "decisions.md#porta-443-no-ci", "trap cleanup EXIT"]) {
      expect(run, word).toContain(word);
    }
    expect(run).toMatch(/cleanup\(\) \{\n {2}start_stopped_units\n/);
  });
});

// The e2e's own lines for the checks on a runner that keeps the port, run as they are over a made-up installer, ss and docker:
// the service started again may not listen yet when --check runs (decisions.md#e2e-porta-443-religada).
describe("the e2e's checks on a runner that keeps the port", () => {
  const block = /step "the checks alone[\s\S]*?\n {2}exit 0\nfi\n/.exec(run)?.[0] ?? "";
  const contains = /^contains\(\) \{[\s\S]*?\n\}/m.exec(run)?.[0] ?? "";
  const dns = "  FIX   installer-e2e.internal does not resolve yet. Create the record.";
  const port = "  FIX   Port 443 is already in use by outbound-proxy. Stop what uses it, then run this again.";
  const listener = "LISTEN 0 4096 127.0.0.2:443 0.0.0.0:*";
  let runs = 0;
  const checks = (listening: string, fixes: string[]) => {
    const dir = join(work, `kept-port-${++runs}`);
    mkdirSync(join(dir, "package", "deploy"), { recursive: true });
    writeFileSync(join(dir, "package", "deploy", "install.sh"), `echo check >>'${dir}/order'\nprintf '%s\\n' ${fixes.map((line) => `'${line}'`).join(" ")}\nexit 1\n`);
    const script = [
      "set -euo pipefail",
      'OUT=$1 STAGE=$1/package DIR=$1/opt DOMAIN=installer-e2e.internal V1=0.0.1 HOST_KEEPS_PORT=443 AS_ROOT=(env) COMMON=()',
      "step() { :; }",
      'fail() { printf "FAILED: %s\\n" "$*" >&2; exit 1; }',
      'sudo() { if [ "$1" = ss ]; then echo "ss ${*: -1}" >>"$OUT/order"; printf %s "$LISTENING"; fi; }',
      contains,
      block,
    ].join("\n");
    const made = spawnSync("bash", ["-c", script, "bash", dir], { encoding: "utf8", env: { ...process.env, LISTENING: listening } });
    return { status: made.status, stdout: made.stdout, stderr: made.stderr, order: readFileSync(join(dir, "order"), "utf8").trim().split("\n") };
  };

  it("asks only for the DNS record when nothing listens on the port, says so, and stops before the install", () => {
    if (!posix) return;
    const made = checks("", [dns]);
    expect(made.status, made.stderr).toBe(0);
    expect(made.stdout).toContain("CI host: nothing listens on port 443 as the checks run");
    expect(made.stdout).toContain("::warning::not installed on this runner");
    expect(made.order).toEqual(["ss sport = :443", "check"]);
  });

  it("asks for the taken port too when something listens on it, and says so", () => {
    if (!posix) return;
    const made = checks(listener, [dns, port]);
    expect(made.status, made.stderr).toBe(0);
    expect(made.stdout).toContain(`CI host: port 443 is listened on as the checks run: ${listener}`);
    expect(made.stdout).toContain("::warning::not installed on this runner");
  });

  it("fails when the checks and what listens on the port disagree", () => {
    if (!posix) return;
    expect(checks(listener, [dns]).stderr).toContain("FAILED: --check found other than the DNS record and the taken port to fix");
    expect(checks("", [dns, port]).stderr).toContain("FAILED: --check found more than the DNS record to fix");
    expect(checks("", [port]).stderr).toContain("FAILED: --check did not name the DNS record");
  });
});

describe("what the e2e changes in the scripts it runs", () => {
  // The only lines of the repository's scripts that differ in what the e2e runs: the stand-in's checksum and the runner's
  // registry in verify.sh, and the two image names in install.sh. Everything else is the file as the repository has it.
  it("patches lines that exist in the repository, and nothing else", () => {
    expect(verify).toMatch(/^VERIFY_COSIGN_SHA256=[0-9a-f]{64}$/m);
    expect(verify).toContain("docker login ghcr.io -u");
    expect(installer).toContain('IMAGE="ghcr.io/$IMAGE_REPO:v$VERSION"');
    expect(installer).toContain('CADDY_IMAGE="ghcr.io/$IMAGE_REPO-caddy:v$VERSION"');
    expect(signing).toContain('[ "$(e2e_changed_lines "$original" "$1")" = 2 ]');
  });

  it("makes a package whose copies differ from the repository's in exactly those lines", () => {
    if (!posix) return;
    const stage = join(work, "package");
    const made = spawnSync(
      "bash",
      ["-c", 'E2E_ROOT="$1"; . "$1/deploy/e2e/signing.sh"; e2e_cosign_sha() { printf "%064d" 7; }; e2e_stage_package "$2"', "bash", ROOT, stage],
      { encoding: "utf8" },
    );
    expect(made.status, made.stderr).toBe(0);
    const diffOf = (file: string) => spawnSync("diff", [join(ROOT, file), join(stage, file)], { encoding: "utf8" }).stdout.split("\n").filter((line) => /^[<>]/.test(line)).map((line) => line.replace(/^([<>])\s+/, "$1 "));
    const verifyDiff = diffOf("deploy/lib/verify.sh");
    expect(verifyDiff).toHaveLength(4);
    expect(verifyDiff.filter((line) => line.startsWith(">")).map((line) => line.trim())).toEqual([
      `> VERIFY_COSIGN_SHA256=${"0".repeat(63)}7`,
      expect.stringContaining('> docker login localhost:5000 -u "$VERIFY_USER" --password-stdin'),
    ]);
    const installerDiff = diffOf("deploy/install.sh");
    expect(installerDiff.filter((line) => line.startsWith(">")).map((line) => line.trim())).toEqual([
      '> IMAGE="localhost:5000/dmzbot:v$VERSION"',
      '> CADDY_IMAGE="localhost:5000/dmzbot-caddy:v$VERSION"',
    ]);
    for (const file of ["deploy/update.sh", "deploy/update-runner.sh", "deploy/backup.sh", "deploy/restore.sh", "deploy/health.sh", "deploy/lib/caddyfile.sh", "deploy/caddy/Caddyfile.template", "deploy/box/prepare-host.sh", "deploy/box/compose.box.yaml"]) {
      expect(readFileSync(join(stage, file), "utf8"), file).toBe(readFileSync(join(ROOT, file), "utf8"));
    }
  });

  it("stages every file the installer downloads, and no other", () => {
    const fetched = [...installer.matchAll(/\bfetch "?(deploy\/[A-Za-z0-9_./$-]+)"? /g)].map((found) =>
      found[1]!.replace("$SECCOMP", "seccomp-dmz-home.json").replace("$APPARMOR_PROFILE", "dmz-home-narrow"));
    expect(installer).toContain("SECCOMP=seccomp-dmz-home.json");
    expect(installer).toContain("APPARMOR_PROFILE=dmz-home-narrow");
    const listed = [...signing.matchAll(/^ {2}(deploy\/[\w./-]+)$/gm)].map((found) => found[1]!);
    expect(new Set(listed)).toEqual(new Set([...fetched, "deploy/install.sh"]));
  });
});

describe("the stand-in for cosign", () => {
  it("is as strict as the VM's call: only verify with an identity and an issuer, by a signature over exactly those and the digest", () => {
    expect(cosign).toContain('[ "${1:-}" = verify ]');
    expect(cosign).toContain("a flag the VM never passes");
    expect(cosign).toContain("openssl dgst -sha256 -verify");
    expect(cosign).toContain("no matching signatures");
    // The signer signs the same three lines it checks, and the identity it signs as is written out in the e2e itself.
    expect(signing).toContain("docker.yml@refs/tags/v%s");
    expect(signing).toContain("openssl dgst -sha256 -sign");
    expect(signing).toContain("https://token.actions.githubusercontent.com");
    // The VM's checker, for its part, has the same identity and issuer as the signer.
    expect(verify).toContain("/.github/workflows/docker.yml@refs/tags/v$iv_version");
    expect(verify).toContain("VERIFY_ISSUER=https://token.actions.githubusercontent.com");
    expect(verify).toContain("VERIFY_REPOSITORY=XxxPhEnOmxxX/DmzBot");
  });

  it("has no way to turn the checks off in what it places: nothing of deploy/ is given a setting for the test", () => {
    expect(code(run) + code(update)).not.toMatch(/DMZ_[A-Z_]*(VERIFY|COSIGN|SIGNATURE)[A-Z_]*=/);
    expect(verify).not.toMatch(/\$\{(VERIFY|DMZ)_[A-Z_]*:-/);
  });
});

describe("the workflow that runs it", () => {
  const step = (name: RegExp) => parsed.jobs.e2e.steps.find((candidate) => name.test(candidate.name ?? ""));
  it("is run for what the e2e uses", () => {
    const paths = parsed.on.pull_request.paths;
    for (const path of ["deploy/caddy/**", "deploy/lib/**", "deploy/backup.sh", "deploy/restore.sh", "deploy/e2e/**", "deploy/install.sh", "deploy/update.sh"]) expect(paths, path).toContain(path);
    expect(paths).not.toContain("deploy/Caddyfile");
    expect(paths).not.toContain("deploy/caddy/Caddyfile.template");
  });

  it("shellchecks every script the e2e runs or places", () => {
    const line = step(/shellcheck/)?.run ?? "";
    for (const file of ["deploy/install.sh", "deploy/backup.sh", "deploy/restore.sh", "deploy/health.sh", "deploy/lib/caddyfile.sh", "deploy/lib/verify.sh", "deploy/update-runner.sh", "deploy/e2e/run.sh", "deploy/e2e/signing.sh", "deploy/e2e/test-cosign.sh", "deploy/box/prepare-host.sh"]) {
      expect(line, file).toContain(file);
    }
    expect(line).toMatch(/^shellcheck -x /);
  });

  it("builds this checkout's server and edge images under the five versions, and serves them from a registry on the runner", () => {
    const text = step(/images, served from a registry/)?.run ?? "";
    expect(text).toContain("registry:2");
    expect(text).toContain("127.0.0.1:5000:5000");
    expect(text).toContain("docker build -q -t localhost:5000/dmzbot:base .");
    expect(text).toContain("deploy/caddy");
    for (const version of ["0.0.1", "0.0.2", "0.0.3", "0.0.4", "0.0.5"]) expect(text).toContain(version);
    expect(text).toContain("ENV DMZ_APP_VERSION=");
    expect(text).toContain("ENV DMZ_SERVER_IMAGE=0");
    expect(text).toContain("dmzbot-caddy:v$version");
    const e2e = step(/Install, make the owner/);
    expect(e2e?.env?.E2E_REPO).toBe("localhost:5000/dmzbot");
    expect(e2e?.run).toBe("bash deploy/e2e/run.sh");
    expect(JSON.stringify(e2e?.env)).not.toMatch(/DMZ_INSTALL|OLD_IMAGE|token/i);
    expect(workflow).not.toContain("ghcr.io");
  });

  it("leaves room for the data's file system, an update's copy and a backup", () => {
    expect(step(/Leave the room/)?.run).toContain("-lt 45");
  });
});

describe("ordinary messages sent to a hook", () => {
  interface HookBody { category: string; sender: "secret" | "address" | "signed"; type: string; body: string }
  const bodies = JSON.parse(read("deploy", "e2e", "hook-bodies.json")) as HookBody[];
  const sends = run.slice(run.indexOf("# ---- hook bodies: begin"), run.indexOf("# ---- hook bodies: end"));

  /** Runs the e2e's own function against `listener`, in place of the edge. */
  async function send(listener: RequestListener, endpointId: string, secret: string) {
    const server = createServer(listener);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const folder = mkdtempSync(join(work, "hooks-")), table = join(folder, "table.txt");
    const script = `set -euo pipefail\nROOT=$1 WORK=$2\nweb() { curl -sS "$@"; }\n${sends}\nIFS= read -r secret\nstatus=0\nhook_bodies "$3" "$4" "$secret" "$5" || status=$?\nexit "$status"`;
    try {
      const status = await new Promise<number>((resolve) => {
        const child = execFile("bash", ["-c", script, "bash", ROOT, folder, `http://127.0.0.1:${(server.address() as AddressInfo).port}`, endpointId, table],
          (error, _stdout, stderr) => { if (stderr) console.error(stderr); resolve(error ? Number(error.code) : 0); });
        child.stdin!.end(`${secret}\n`);
      });
      return { status, rows: readFileSync(table, "utf8").trimEnd().split("\n") };
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  function receiver() {
    const received: unknown[] = [];
    const manager = new WebhookManager({ file: join(mkdtempSync(join(work, "hooks-data-")), "webhooks.json"), botState: () => "ready", enqueue: () => { throw new Error("a paused webhook started a run"); } });
    const { webhook, secret } = manager.create({ name: "E2E hook", prompt: "Read it", botId: "bot-1" });
    manager.update(webhook.id, { enabled: false });
    const receive = manager.receive.bind(manager);
    manager.receive = (endpointId, given, event) => { received.push(event.payload); return receive(endpointId, given, event); };
    return { received, endpointId: webhook.endpointId, secret, handle: createWebhookIngressHandler(manager) };
  }

  it("cover each kind of ordinary message, in Portuguese, with nobody's real data", () => {
    expect(new Set(bodies.map(({ category }) => category)).size).toBe(bodies.length);
    for (const word of ["punctuation", "emoji", "website address", "code snippet", "nested JSON", "form", "signature", "long text"]) {
      expect(bodies.some(({ category }) => category.includes(word)), word).toBe(true);
    }
    for (const { category, type, body } of bodies) {
      if (type === "application/json") expect(() => JSON.parse(body), category).not.toThrow();
      for (const [host] of body.matchAll(/(?<=https?:\/\/|@)[\w.-]+/g)) expect(host, category).toMatch(/(^|\.)example\.(com|org)$/);
    }
    expect(bodies.some(({ body }) => /[ãçé]/.test(body))).toBe(true);
  });

  it.runIf(posix)("reach the receiver whole: it reads each one, and a paused webhook starts no run", async () => {
    const hook = receiver();
    const { status, rows } = await send((req, res) => void hook.handle(req, res), hook.endpointId, hook.secret);
    expect(rows).toEqual(bodies.map(({ category }) => `arrived  ${category}`));
    expect(status).toBe(0);
    expect(hook.received).toEqual(bodies.map(({ type, body }) => type === "application/json" ? JSON.parse(body)
      : type === "application/x-www-form-urlencoded" ? Object.fromEntries(new URLSearchParams(body)) : body));
  });

  it.runIf(posix)("are all sent and listed by category when some are refused, and the step then fails", async () => {
    const hook = receiver();
    let sent = 0;
    const { status, rows } = await send((req, res) => {
      sent += 1;
      if (sent === 2) { req.resume(); res.writeHead(403).end(); return; }
      if (sent === 3) { req.resume(); res.writeHead(502).end(); return; }
      void hook.handle(req, res);
    }, hook.endpointId, hook.secret);
    expect(status).toBe(1);
    expect(rows).toHaveLength(bodies.length);
    expect(rows.slice(0, 4)).toEqual([`arrived  ${bodies[0]!.category}`, `blocked  ${bodies[1]!.category}`, `error 502  ${bodies[2]!.category}`, `arrived  ${bodies[3]!.category}`]);
  });

  it("are the only thing the edge lets by: an attack outside a hook's body, or in the body of another route, is still blocked", () => {
    const edge = run.slice(run.indexOf('step "the edge: HSTS'), run.indexOf("# ---- hook bodies: begin"));
    for (const check of [
      'edge_refuses -A "$ATTACK" -H \'content-type: application/json\' --data "$ORDINARY" "https://$DOMAIN/hooks/e2e" ||',
      'edge_refuses -H \'content-type: application/json\' --data "$ORDINARY" "https://$DOMAIN/hooks/e2e?$ATTACK_QUERY" ||',
      'edge_refuses --data-urlencode "$ATTACK" "https://$DOMAIN$path" ||',
      '! edge_refuses --data-urlencode "q=hello" "https://$DOMAIN$path" ||',
      // Plain text is taken on the hooks alone (Q556), where any other type stays blocked.
      '! edge_refuses -H \'content-type: text/plain\' --data "hello" "https://$DOMAIN/hooks/e2e" ||',
      'edge_refuses -H \'content-type: application/octet-stream\' --data "hello" "https://$DOMAIN/hooks/e2e" ||',
      'edge_refuses -H \'content-type: text/plain\' --data "hello" "https://$DOMAIN$path" ||',
    ]) expect(edge, check).toContain(check);
    expect(edge).toContain("for path in / /api/identity/me; do");
    // The server has 403s of its own, with a body: only the edge's, which has none, counts.
    expect(edge).toMatch(/^edge_refuses\(\) \{ .*'%\{http_code\} %\{size_download\}'.* = "403 0" \]; \}$/m);
    // What a hook's body matches is still written in Caddy's log.
    const step = run.slice(run.indexOf('step "ordinary messages to a hook'), run.indexOf('step "the limit'));
    expect(step.indexOf("before=$(caddy_log_lines)")).toBeGreaterThan(0);
    expect(step.indexOf("before=$(caddy_log_lines)")).toBeLessThan(step.indexOf("hook_bodies "));
    expect(step.indexOf("after=$(caddy_log_lines)")).toBeGreaterThan(step.indexOf("hook_bodies "));
  });

  it("are sent through the edge, to a paused webhook, with the table kept as evidence", () => {
    const step = run.slice(run.indexOf('step "ordinary messages to a hook'), run.indexOf('step "the limit'));
    expect(step).toContain('hook_bodies "https://$DOMAIN"');
    expect(step).toContain('"$OUT/hook-bodies.txt"');
    expect(step).toContain("enabled: false");
    expect(step.indexOf("cat ")).toBeLessThan(step.indexOf("fail \"the edge"));
  });
});
