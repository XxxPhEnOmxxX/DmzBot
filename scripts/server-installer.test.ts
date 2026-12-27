import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { BOX_WARN_ONLY_CHECKS } from "../shared/bot-sandbox.ts";

const ROOT = join(import.meta.dirname, "..");
const SCRIPT = join(ROOT, "deploy", "install.sh");
const script = readFileSync(SCRIPT, "utf8");
const posix = process.platform !== "win32";
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const TOKEN = "t0ken-of-the-registry";
const BOX_PASSED = '{"box":"bwrap","total":31,"passed":31,"failed":[],"results":[{"id":"config-hidden","ok":true},{"id":"messages-db-hidden","ok":true}]}';
const BOX_FAILED = '{"box":"bwrap","total":31,"passed":30,"failed":["config-hidden"],"results":[{"id":"config-hidden","ok":false}]}';
const FILES = "https://raw.githubusercontent.com/XxxPhEnOmxxX/DmzBot";
const SOURCE = `${FILES}/v0.1.151`;
/** The release a run installs, as --version names it, and the two images it is: used only by the digest cosign verified (Task 5). */
const VERSION = "0.1.151";
const DMZ_DIGEST = `sha256:${"d".repeat(64)}`;
const CADDY_DIGEST = `sha256:${"c".repeat(64)}`;
const IMAGE = `ghcr.io/xxxphenomxxx/dmzbot@${DMZ_DIGEST}`;
const CADDY_IMAGE = `ghcr.io/xxxphenomxxx/dmzbot-caddy@${CADDY_DIGEST}`;
/** A made-up GHCR token: a test looks for it in every argument and every line of output. */
const GHCR_SECRET = "ghp_f4k3t0k3nf0rth3inst4ll3r0123456789";
const IDENTITY = `https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/tags/v${VERSION}`;
const ISSUER = "https://token.actions.githubusercontent.com";
// The stand-in cosign, as the installer downloads it: lib/verify.sh with its pinned checksum swapped for the stand-in's.
const FIXTURES = mkdtempSync(join(tmpdir(), "dmz-server-install-fixtures-"));
const FAKE_COSIGN = `#!/bin/sh
echo "cosign $*" >> "$FAKE_LOG"
[ -z "\${FAKE_COSIGN_FAIL:-}" ] || { echo "Error: no matching signatures: $FAKE_COSIGN_FAIL" >&2; exit 1; }
for last; do :; done
case "$last" in
  *@sha256:*) digest=\${last#*@} ;;
  *dmzbot-caddy*) digest=sha256:${"c".repeat(64)} ;;
  *) digest=sha256:${"d".repeat(64)} ;;
esac
printf '[{"critical":{"identity":{"docker-reference":"x"},"image":{"docker-manifest-digest":"%s"},"type":"cosign container image signature"},"optional":null}]\\n' "$digest"
`;
writeFileSync(join(FIXTURES, "cosign"), FAKE_COSIGN);
writeFileSync(join(FIXTURES, "cosign-tampered"), "#!/bin/sh\nexit 0\n");
const REAL_VERIFY = readFileSync(join(ROOT, "deploy", "lib", "verify.sh"), "utf8");
const COSIGN_PIN = /^VERIFY_COSIGN_SHA256=([0-9a-f]{64})$/m.exec(REAL_VERIFY)?.[1] ?? "";
writeFileSync(join(FIXTURES, "verify.sh"), REAL_VERIFY.replace(COSIGN_PIN, createHash("sha256").update(FAKE_COSIGN).digest("hex")));
writeFileSync(join(FIXTURES, "ghcr-token"), `${GHCR_SECRET}\n`, { mode: 0o600 });
chmodSync(join(FIXTURES, "ghcr-token"), 0o600);
const TOKEN_FILE = join(FIXTURES, "ghcr-token");
/** A first install: the domain and the e-mail the HTTPS certificates are registered with. */
/** age's own example public key (age-encryption.org): the daily backup is encrypted to it. */
const AGE = "age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p";
const OWNER = "owner@example.com";
/** What `dmzbot owner create` prints: the setup link, whose fragment signs in as the owner once. */
const OWNER_LINK = "https://bots.example.com/configurar#0wner-link-t0ken";
const INSTALL = ["--domain", "bots.example.com", "--acme-email", "ops@example.com", "--age-recipient", AGE, "--owner-email", OWNER, "--version", VERSION, "--ghcr-token-file", TOKEN_FILE];
const REAL_TOOLS = ["sed", "awk", "grep", "cat", "head", "tail", "tr", "sort", "cut", "mkdir", "mktemp", "chmod", "chown", "mv", "rm", "dirname", "sh", "stat", "install", "find", "readlink", "sha256sum"];

/** A server that passes every check: Ubuntu 24.04, x86-64, 4 cores, 8 GB, 80 GB free, Docker 27, free ports, a domain that points here. */
const HEALTHY = {
  FAKE_UID: "0", FAKE_ARCH: "x86_64", FAKE_CPUS: "4", FAKE_FREE_GB: "80", FAKE_DOCKER: "27.3.1", FAKE_SECURITY: '["name=apparmor","name=seccomp,profile=builtin"]',
  FAKE_COMPOSE: "0", FAKE_PUBLIC_IP: "203.0.113.7", FAKE_LOCAL_IP: "10.0.0.5", FAKE_DNS: "203.0.113.7", FAKE_NOW: "1794268800", FAKE_THEIRS: "1794268790",
  FAKE_STABLE: "404", FAKE_RELEASE: "v0.1.151", FAKE_RELEASE_STATUS: "200", FAKE_HEALTH: "healthy", FAKE_HTTPS: '{"ok":true}',
  FAKE_IMAGE_ENV: '["PATH=/usr/bin","HOME=/data","DMZ_SERVER_IMAGE=1"]', FAKE_BOX_CHECK: BOX_PASSED, FAKE_SOURCE: "published",
};

interface Server {
  env?: Record<string, string>;
  osRelease?: string | null;
  memoryKb?: number;
  userns?: { max?: string; clone?: string };
  /** /sys/module/apparmor/parameters/enabled; null: the kernel has no AppArmor. */
  apparmor?: string | null;
  /** Leave these stand-ins out, as on a server without the tool. */
  without?: string[];
  /** The umask the installer is started with, as a root shell may have it. */
  umask?: string;
  /** Run in a terminal (a pty, util-linux's script), as a person at the console: its output is the terminal's. */
  terminal?: boolean;
  /** More files on the made-up server, by their path under its root (etc/dmzbot/...). */
  files?: Record<string, string>;
  /** Run without the --version and --ghcr-token-file every run is given: a run again keeps what the first pinned. */
  bare?: boolean;
}

/** Stand-ins for every tool install.sh asks about the machine, written once: what each answers comes from the run's FAKE_ settings. */
const STUBS: Record<string, string> = {
  apparmor_parser: 'echo "apparmor_parser $*" >> "$FAKE_LOG"',
  id: 'echo "$FAKE_UID"',
  uname: 'echo "$FAKE_ARCH"',
  nproc: 'echo "$FAKE_CPUS"',
  sleep: 'echo "sleep $*" >> "$FAKE_LOG"',
  // The data folder's own file system (2026-12-12-09, Q219): a mount is "made" when systemctl starts its unit.
  systemctl: `echo "systemctl $*" >> "$FAKE_LOG"; case "$*" in "enable --now "*.mount) : > "$FAKE_LOG.mounted" ;; esac`,
  "systemd-escape": `for last; do :; done; printf '%s.mount\\n' "$(printf '%s' "$last" | sed 's|^/||; s|/$||; s|/|-|g')"`,
  mountpoint: `[ -n "\${FAKE_MOUNTED:-}" ] || [ -e "$FAKE_LOG.mounted" ]`,
  fallocate: `echo "fallocate $*" >> "$FAKE_LOG"; for last; do :; done; : > "$last"`,
  "mkfs.ext4": 'echo "mkfs.ext4 $*" >> "$FAKE_LOG"',
  // The backup's tool (2026-12-12-09, Task 7): apt-get installs nothing here, it only says it was asked.
  age: 'echo "age $*" >> "$FAKE_LOG"',
  // apt-get installs auditd's augenrules, beside itself, as the package would.
  "apt-get": `echo "apt-get $*" >> "$FAKE_LOG"; [ "\${FAKE_APT:-0}" = 0 ] || exit "$FAKE_APT"
case "$*" in "install -y auditd") printf '#!/bin/sh\\necho "augenrules $*" >> "$FAKE_LOG"\\n' > "$(dirname "$0")/augenrules"; chmod 755 "$(dirname "$0")/augenrules" ;; esac`,
  // The operator's access record (2026-12-12-09, Q64): auditd's rules are loaded by augenrules.
  augenrules: 'echo "augenrules $*" >> "$FAKE_LOG"',
  blkid: `echo "blkid $*" >> "$FAKE_LOG"; printf '%s' "\${FAKE_BLKID:-}"`,
  lsblk: 'echo "${FAKE_DISK_BYTES:-107374182400}"',
  df: 'echo "Filesystem 1024-blocks Used Available Capacity Mounted on"; echo "/dev/sda1 0 0 $((FAKE_FREE_GB * 1048576)) 10% /"',
  ss: `case "$*" in *":80") printf '%s' "\${FAKE_SS_80:-}" ;; *":443") printf '%s' "\${FAKE_SS_443:-}" ;; esac`,
  getent: 'for address in ${FAKE_DNS:-}; do echo "$address STREAM $2"; done',
  ip: 'echo "2: eth0    inet $FAKE_LOCAL_IP/24 brd 10.0.0.255 scope global eth0"',
  date: `case "$*" in
  "-u +%s") echo "$FAKE_NOW" ;;
  "-u -d "*) echo "$FAKE_THEIRS" ;;
  "-u +%Y") echo "\${FAKE_YEAR:-2026}" ;;
  *) echo "2026-11-10 12:00" ;;
esac`,
  curl: `echo "curl $*" >> "$FAKE_LOG"
blocked() { case " \${FAKE_BLOCKED:-} " in *" $1 "*) return 0 ;; esac; return 1; }
case "$*" in
  *"-K -"*releases/latest*) cat >> "$FAKE_LOG.stdin"; [ -z "\${FAKE_TOKEN_REFUSED:-}" ] || exit 22; printf '{\\n  "tag_name": "%s",\\n  "name": "x"\\n}\\n' "$FAKE_RELEASE" ;;
  *"-K - -fsSL"*) cat >> "$FAKE_LOG.stdin"
    case "$*" in
      */manifests/sha256:*) printf '%s' "\${FAKE_MANIFEST:-}" ;;
      */manifests/*) printf '%s' "\${FAKE_INDEX:-}" ;;
      */blobs/*) printf '%s' "\${FAKE_CONFIG:-}" ;;
    esac ;;
  *"-K -"*) cat >> "$FAKE_LOG.stdin"
    if blocked ghcr.io; then exit 7; fi
    case "$*" in */manifests/stable) printf '%s' "$FAKE_STABLE" ;; *) printf '%s' "$FAKE_RELEASE_STATUS" ;; esac ;;
  *cdn-cgi/trace*) printf 'fl=1\\nip=%s\\nts=1\\n' "$FAKE_PUBLIC_IP" ;;
  "-sSI "*) printf 'HTTP/2 405\\r\\ndate: Tue, 10 Nov 2026 12:00:00 GMT\\r\\n' ;;
  *ghcr.io/token*) if blocked ghcr.io; then exit 7; fi; printf '{"token":"${TOKEN}"}' ;;
  *releases/latest*) printf '{\\n  "tag_name": "%s",\\n  "name": "x"\\n}\\n' "$FAKE_RELEASE" ;;
  *--resolve*) printf '%s' "\${FAKE_HTTPS:-}" ;;
  *"/install.sh -o "*) exit 22 ;;
  *"${FILES}/"*" -o "*) source=$FAKE_SOURCE
    # no-sandbox: everything is there but the sandbox's own files.
    case "$*" in *deploy/box/*) [ "$source" != no-sandbox ] || exit 22 ;; esac
    [ "$source" != no-sandbox ] || source=published
    case "$*" in
      *"${FILES}/main/"*) [ "$source" = published ] || [ "$source" = main-only ] || exit 22 ;;
      *) [ "$source" = published ] || exit 22 ;;
    esac
    for last; do :; done
    case "$*" in
      *deploy/box/prepare-host.sh*) printf '#!/bin/sh\\necho "prepare-host\${1:+ $1} profiles=$DMZBOT_PROFILES_DIR" >> "$FAKE_LOG"\\nexit "\${FAKE_PREPARE:-0}"\\n' > "$last" ;;
      *deploy/lib/caddyfile.sh*) cat "${join(ROOT, "deploy", "lib", "caddyfile.sh")}" > "$last" ;;
      *deploy/lib/verify.sh*) cat "${join(FIXTURES, "verify.sh")}" > "$last" ;;
      *deploy/caddy/Caddyfile.template*) cat "${join(ROOT, "deploy", "caddy", "Caddyfile.template")}" > "$last" ;;
      *deploy/update-runner.sh*) printf '#!/bin/sh\\necho "update-runner $*" >> "$FAKE_LOG"\\nexit "\${FAKE_RUNNER:-0}"\\n' > "$last" ;;
      *) printf 'the repository file\\n' > "$last" ;;
    esac ;;
  *"github.com/sigstore/cosign/releases/download/"*" -o "*) for last; do :; done
    [ -z "\${FAKE_COSIGN_DOWNLOAD_FAILS:-}" ] || exit 22
    cat "${join(FIXTURES, "cosign")}\${FAKE_COSIGN_TAMPERED:+-tampered}" > "$last" ;;
  *"get.docker.com -o "*) exit 22 ;;
  *) for last; do :; done
    host=$(printf '%s' "$last" | sed -e 's#^[a-z]*://##' -e 's#/.*##')
    if blocked "$host"; then exit 7; fi
    # FAKE_WAVERING: no answer the first time an address is asked, and one from then on.
    case " \${FAKE_WAVERING:-} " in *" $host "*) [ -e "$FAKE_LOG.$host" ] || { : > "$FAKE_LOG.$host"; exit 28; } ;; esac ;;
esac`,
  docker: `echo "docker $*" >> "$FAKE_LOG"
case "$*" in
  "version --format"*) [ -n "$FAKE_DOCKER" ] || exit 1; echo "$FAKE_DOCKER" ;;
  "info --format {{json .SecurityOptions}}") echo "$FAKE_SECURITY" ;;
  "info --format {{.DockerRootDir}}") echo /nonexistent/docker ;;
  "compose version") exit "$FAKE_COMPOSE" ;;
  "ps -q --filter label=com.docker.compose.project=dmzbot --filter label=com.docker.compose.service=caddy") printf '%s' "\${FAKE_OURS:-}" ;;
  "inspect --format {{.State.Pid}} c1") echo "\${FAKE_EDGE_PID:-4242}" ;;
  "ps -aq --filter name=dmzbot-connector") printf '%s' "\${FAKE_CONNECTOR:-}" ;;
  "run --rm --network none --entrypoint id "*" -u") /usr/bin/id -u ;;
  "run --rm --network none --entrypoint id "*" -g") /usr/bin/id -g ;;
  "login ghcr.io -u dmzbot --password-stdin") cat >> "$FAKE_LOG.login-stdin"; exit "\${FAKE_LOGIN:-0}" ;;
  compose*" ps -q dmz") echo c1 ;;
  compose*" ps -a -q dmz") printf '%s' "\${FAKE_CONTAINER-c1}" ;;
  "image inspect -f {{json .Config.Env}} "*) echo "$FAKE_IMAGE_ENV" ;;
  "image inspect -f {{index .Config.Labels "*) echo "\${FAKE_IMAGE_VERSION-v0.1.151}" ;;
  "compose exec -T dmz node dist-server/bot-box/box-check.js --public=none") echo "$FAKE_BOX_CHECK"; case "$FAKE_BOX_CHECK" in *'"failed":[]'*) ;; *) exit 1 ;; esac ;;
  "inspect --format {{.State.Health.Status}} c1") echo "$FAKE_HEALTH" ;;
  "compose exec -T dmz dmzbot owner create --email "*)
    case "\${FAKE_OWNER:-}" in
      exists) echo "This server already has an owner. To get back in as the owner, run: dmzbot owner recover" >&2; exit 1 ;;
      broken) echo "There is no identity database here." >&2; exit 1 ;;
    esac
    echo "Open this link in a browser. It works once, for one hour, and is shown only here:"
    echo "${OWNER_LINK}" ;;
  "inspect -f {{.Config.Image}} c1") printf '%s' "\${FAKE_RUNNING_IMAGE:-}" ;;
esac`,
};

let stubs = "";
beforeAll(() => {
  stubs = mkdtempSync(join(tmpdir(), "dmz-server-install-stubs-"));
  for (const [name, body] of Object.entries(STUBS)) {
    writeFileSync(join(stubs, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(stubs, name), 0o755);
  }
});
afterAll(() => {
  rmSync(stubs, { recursive: true, force: true });
  rmSync(FIXTURES, { recursive: true, force: true });
});

/** Runs install.sh on a made-up server: only the stand-ins and a few plain tools on its PATH, and its files under a folder of the test's. */
function run(args: string[], server: Server = {}, kept?: { dir: string }) {
  const dir = kept?.dir ?? mkdtempSync(join(tmpdir(), "dmz-server-install-"));
  if (!kept) dirs.push(dir);
  const bin = join(dir, "bin");
  const sysroot = join(dir, "sysroot");
  const install = join(dir, "opt", "dmzbot");
  const log = join(dir, "calls.log");
  rmSync(bin, { recursive: true, force: true });
  rmSync(log, { force: true });
  rmSync(sysroot, { recursive: true, force: true });
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(dir, "opt"), { recursive: true });
  for (const name of REAL_TOOLS) {
    const found = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"].map((folder) => join(folder, name)).find((path) => existsSync(path));
    if (found) symlinkSync(found, join(bin, name));
  }
  for (const name of Object.keys(STUBS)) if (!server.without?.includes(name)) symlinkSync(join(stubs, name), join(bin, name));
  mkdirSync(join(sysroot, "etc"), { recursive: true });
  mkdirSync(join(sysroot, "proc", "sys", "user"), { recursive: true });
  mkdirSync(join(sysroot, "proc", "sys", "kernel"), { recursive: true });
  mkdirSync(join(sysroot, "sys", "module", "apparmor", "parameters"), { recursive: true });
  if (server.apparmor !== null) writeFileSync(join(sysroot, "sys", "module", "apparmor", "parameters", "enabled"), `${server.apparmor ?? "Y"}\n`);
  if (server.osRelease !== null) {
    writeFileSync(join(sysroot, "etc", "os-release"), server.osRelease ?? 'PRETTY_NAME="Ubuntu 24.04.1 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\nID=ubuntu\nID_LIKE=debian\n');
  }
  for (const [path, text] of Object.entries(server.files ?? {})) {
    mkdirSync(join(sysroot, path, ".."), { recursive: true });
    writeFileSync(join(sysroot, path), text);
  }
  writeFileSync(join(sysroot, "proc", "meminfo"), `MemTotal:       ${server.memoryKb ?? 8_100_000} kB\nMemFree:         1000000 kB\n`);
  writeFileSync(join(sysroot, "proc", "sys", "user", "max_user_namespaces"), `${server.userns?.max ?? "63000"}\n`);
  if (server.userns?.clone !== undefined) writeFileSync(join(sysroot, "proc", "sys", "kernel", "unprivileged_userns_clone"), `${server.userns.clone}\n`);
  // Every run names the release and where the GHCR token is, as a person's first install does; `bare` leaves them out.
  const given = (flag: string) => args.some((arg) => arg === flag || arg.startsWith(`${flag}=`));
  const argv = [...args];
  if (!server.bare && !args.includes("--uninstall")) {
    if (!given("--version")) argv.push("--version", VERSION);
    if (!given("--ghcr-token-file")) argv.push("--ghcr-token-file", TOKEN_FILE);
  }
  const command = server.umask ? ["-c", `umask ${server.umask}; exec /bin/sh "$0" "$@"`, SCRIPT, ...argv] : [SCRIPT, ...argv];
  const env = { PATH: bin, FAKE_LOG: log, DMZ_INSTALL_SYSROOT: sysroot, DMZ_INSTALL_DIR: install, ...HEALTHY, DMZ_INSTALL_SOURCE: SOURCE, ...server.env };
  const quoted = ["/bin/sh", ...command].map((arg) => `'${arg.replaceAll("'", "'\\''")}'`).join(" ");
  const ran = server.terminal
    ? spawnSync("/usr/bin/script", ["-qec", quoted, "/dev/null"], { encoding: "utf8", env: { ...env, SHELL: "/bin/sh" }, timeout: 60_000 })
    : spawnSync("/bin/sh", command, { encoding: "utf8", env, timeout: 60_000 });
  // A terminal has one stream, with its own line ends.
  const result = server.terminal ? { ...ran, stdout: ran.stdout.replaceAll("\r\n", "\n"), stderr: "" } : ran;
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [];
  const fixes = result.stdout.split("\n").filter((line) => line.startsWith("  FIX   ")).map((line) => line.slice(8));
  return { ...result, calls, fixes, dir, install, docker: calls.filter((call) => call.startsWith("docker ")), all: result.stdout + result.stderr };
}

const READS = /^docker (version --format|info --format|compose version$|ps -q --filter)/;

describe.skipIf(!posix)("deploy/install.sh", () => {
  it("is plain POSIX sh, as `curl … | sh` runs it", () => {
    expect(spawnSync("sh", ["-n", SCRIPT]).status).toBe(0);
    const dash = spawnSync("dash", ["-n", SCRIPT]);
    if (!dash.error) expect(dash.status).toBe(0);
    expect(script.startsWith("#!/bin/sh\n")).toBe(true);
    for (const bashism of [/\[\[/, /\bfunction\s+\w+/, /\blocal\s/, /<<</, /\$\{[A-Za-z_]+\[/, /\bsource\s/, /&>/]) expect(script, String(bashism)).not.toMatch(bashism);
  });

  it("runs nothing when the download is cut off, wherever the cut falls", () => {
    expect(script.trimEnd().split("\n").at(-1)).toBe('main "$@"');
    const lines = script.split("\n");
    const dir = mkdtempSync(join(tmpdir(), "dmz-server-install-cut-"));
    dirs.push(dir);
    const marker = join(dir, "ran");
    const bin = join(dir, "bin");
    mkdirSync(bin);
    for (const name of [...REAL_TOOLS.filter((tool) => tool !== "sh"), "docker", "curl", "id", "uname", "nproc", "df", "ss", "getent", "ip", "date", "sleep", "systemctl", "systemd-escape", "mountpoint", "fallocate", "mkfs.ext4", "blkid", "lsblk", "age", "apt-get", "augenrules"]) {
      writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${marker}"\n`);
      chmodSync(join(bin, name), 0o755);
    }
    for (let cut = 1; cut < lines.length - 1; cut += 7) {
      const partial = join(dir, "partial.sh");
      writeFileSync(partial, lines.slice(0, cut).join("\n"));
      spawnSync("/bin/sh", [partial, "--domain", "bots.example.com"], { env: { PATH: bin, DMZ_INSTALL_DIR: join(dir, "opt") }, timeout: 20_000 });
      expect(existsSync(marker), `cut after line ${cut}`).toBe(false);
      expect(existsSync(join(dir, "opt")), `cut after line ${cut}`).toBe(false);
    }
  });

  it("--check passes a ready server, names every check, and changes nothing", () => {
    const result = run(["--check", "--domain", "Bots.Example.com"], { env: { FAKE_UID: "1000" } });
    expect(result.all).toContain("This server is ready for DmzBot. Nothing was changed.");
    expect(result.status).toBe(0);
    expect(result.fixes).toEqual([]);
    for (const line of [
      "operating system: Ubuntu 24.04.1 LTS", "processor: x86-64", "processor cores: 4", "memory: 7.7 GB", "Docker: 27.3.1, with Compose", "free disk: 80 GB",
      "ports 80 and 443: free", "user namespaces: on", "bots' sandbox: AppArmor is on, so this server can be prepared for it", "DNS: bots.example.com points at this server (203.0.113.7)",
      "outbound: the image registries and Let's Encrypt are reachable", "clock: right", `version: ${VERSION} (its images' signatures are checked before they are used)`,
    ]) expect(result.stdout).toContain(`  ok    ${line}`);
    expect(result.docker.filter((call) => !READS.test(call))).toEqual([]);
    expect(existsSync(result.install)).toBe(false);
    expect(result.calls.some((call) => call.includes("get.docker.com"))).toBe(false);
  });

  it.each<[string, Server, RegExp]>([
    ["Debian", { osRelease: 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nVERSION_ID="12"\nID=debian\n' }, /^This server runs Debian GNU\/Linux 12 \(bookworm\)\. DmzBot's installer runs on Ubuntu 22\.04 or 24\.04/],
    ["an old Ubuntu", { osRelease: 'PRETTY_NAME="Ubuntu 20.04.6 LTS"\nVERSION_ID="20.04"\nID=ubuntu\n' }, /^This server runs Ubuntu 20\.04\.6 LTS\./],
    ["no os-release", { osRelease: null }, /operating system can't be identified/],
    ["an ARM processor", { env: { FAKE_ARCH: "aarch64" } }, /^This server's processor is aarch64\..*pick an x86-64 server\.$/],
    ["one core", { env: { FAKE_CPUS: "1" } }, /^This server has 1 processor core\. DmzBot needs at least 2/],
    ["2 GB of memory", { memoryKb: 2_000_000 }, /^This server has 1\.9 GB of memory\. DmzBot needs at least 4 GB/],
    ["a full disk", { env: { FAKE_FREE_GB: "5" } }, /^This server has only 5 GB free at .*DmzBot needs at least 20 GB/],
    ["no curl", { without: ["curl"] }, /^curl isn't installed\. Run: sudo apt-get install -y curl/],
    ["no Docker", { without: ["docker"] }, /^Docker isn't installed\. Run this again with --install-docker/],
    ["Docker stopped", { env: { FAKE_DOCKER: "" } }, /^Docker is installed but not running\. Start it with: sudo systemctl enable --now docker/],
    ["an old Docker", { env: { FAKE_DOCKER: "20.10.24" } }, /^Docker 20\.10\.24 is too old; DmzBot needs Docker 24 or newer/],
    ["rootless Docker", { env: { FAKE_SECURITY: '["name=seccomp","name=rootless"]' } }, /^Docker runs in rootless mode here/],
    ["Docker without Compose", { env: { FAKE_COMPOSE: "1" } }, /^Docker is here without its Compose plugin\. Run: sudo apt-get install -y docker-compose-plugin/],
    ["port 80 taken", { env: { FAKE_SS_80: 'LISTEN 0 511 0.0.0.0:80 0.0.0.0:* users:(("nginx",pid=812,fd=6))' } }, /^Port 80 is already in use by nginx\. Stop what uses it \(for example: sudo systemctl disable --now nginx\)/],
    ["port 80 taken by another container", { env: { FAKE_SS_80: 'LISTEN 0 4096 0.0.0.0:80 0.0.0.0:* users:(("docker-proxy",pid=9,fd=4))' } }, /^Port 80 is already in use by another Docker container\. Find it with: sudo docker ps/],
    ["port 443 taken by an unnamed program", { env: { FAKE_SS_443: "LISTEN 0 511 0.0.0.0:443 0.0.0.0:*" } }, /^Port 443 is already in use\. Stop what uses it, then run this again\.$/],
    ["a domain with no record", { env: { FAKE_DNS: "" } }, /^bots\.example\.com does not resolve yet\. Add an A record for it pointing at 203\.0\.113\.7/],
    ["a domain that points elsewhere", { env: { FAKE_DNS: "198.51.100.9" } }, /^bots\.example\.com points at 198\.51\.100\.9, not at this server \(203\.0\.113\.7\)\. Change its A record to 203\.0\.113\.7/],
    ["Let's Encrypt blocked", { env: { FAKE_BLOCKED: "acme-v02.api.letsencrypt.org" } }, /^This server can't reach acme-v02\.api\.letsencrypt\.org over HTTPS \(port 443\)\. Allow outbound HTTPS/],
    ["user namespaces off", { userns: { max: "0" } }, /^This server switches off user namespaces, which the bots' sandbox needs\. Run: printf/],
    ["unprivileged user namespaces off", { userns: { clone: "0" } }, /^This server switches off user namespaces/],
    ["no AppArmor", { apparmor: null }, /^This server is missing AppArmor or its tools, which the bots' sandbox needs\. Run: sudo apt-get install -y apparmor {2}then restart the server and run this again\.$/],
    ["AppArmor without its tools", { without: ["apparmor_parser"] }, /^This server is missing AppArmor or its tools/],
    ["this repository's files blocked", { env: { FAKE_BLOCKED: "raw.githubusercontent.com" } }, /^This server can't reach raw\.githubusercontent\.com over HTTPS/],
    ["a clock an hour off", { env: { FAKE_THEIRS: "1794265200" } }, /^This server's clock is 60 minutes off, so HTTPS certificates will be refused\. Run: sudo timedatectl set-ntp true/],
    ["no version named", { bare: true }, /^Name the version to install with --version X\.Y\.Z, the release's number\.$/],
    ["no source named", { env: { DMZ_INSTALL_SOURCE: "" } }, /^Name where the installer's files come from with DMZ_INSTALL_SOURCE \(file:\/\/\/path\/to\/DmzBot or https:\/\/…\)\.$/],
  ])("--check on %s prints the one thing to fix", (_name, server, sentence) => {
    const result = run(["--check", "--domain", "bots.example.com"], server);
    expect(result.fixes).toHaveLength(1);
    expect(result.fixes[0]).toMatch(sentence);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("fix the 1 line(s) marked FIX above. Nothing was changed.");
    expect(result.docker.filter((call) => !READS.test(call))).toEqual([]);
    expect(existsSync(result.install)).toBe(false);
  });

  it("names every blocked address in one line", () => {
    const result = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_BLOCKED: "ghcr.io registry-1.docker.io" } });
    expect(result.fixes).toEqual([
      "This server can't reach ghcr.io registry-1.docker.io over HTTPS (port 443). Allow outbound HTTPS to them in your firewall, then run this again.",
    ]);
  });

  it("asks an address that gave no answer once more, and passes when it answers then", () => {
    const result = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_WAVERING: "ghcr.io auth.docker.io" } });
    expect(result.fixes).toEqual([]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("outbound: the image registries and Let's Encrypt are reachable");
    expect(result.calls.filter((call) => call.startsWith("sleep "))).toEqual(["sleep 2"]);
    expect(run(["--check", "--domain", "bots.example.com"]).calls.filter((call) => call.startsWith("sleep "))).toEqual([]);
  });

  it("asks only the addresses that gave no answer again, and names those still without one", () => {
    const result = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_BLOCKED: "production.cloudflare.docker.com registry-1.docker.io", FAKE_WAVERING: "auth.docker.io" } });
    expect(result.fixes).toEqual([
      "This server can't reach registry-1.docker.io production.cloudflare.docker.com over HTTPS (port 443). Allow outbound HTTPS to them in your firewall, then run this again.",
    ]);
    const asked = (url: string) => result.calls.filter((call) => call.startsWith("curl -sS -o /dev/null --max-time") && call.endsWith(` ${url}`)).length;
    expect(["https://registry-1.docker.io/v2/", "https://production.cloudflare.docker.com/", "https://auth.docker.io/", "https://github.com/"].map(asked)).toEqual([2, 2, 2, 1]);
  });

  it("tells this install's own Caddy from another one by its process, since the edge shares the host's network", () => {
    const listening = 'LISTEN 0 4096 *:443 *:* users:(("caddy",pid=777,fd=7))';
    const other = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_SS_443: listening, FAKE_OURS: "c1", FAKE_EDGE_PID: "4242" } });
    expect(other.fixes.join("\n")).toMatch(/^Port 443 is already in use by caddy\. Stop what uses it/m);
    const none = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_SS_443: listening } });
    expect(none.fixes.join("\n")).toMatch(/^Port 443 is already in use by caddy\./m);
    const ours = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_SS_443: listening, FAKE_OURS: "c1", FAKE_EDGE_PID: "777" } });
    expect(ours.fixes).toEqual([]);
    expect(ours.stdout).toContain("  ok    ports 80 and 443: held by this install");
  });

  it("accepts ports its own install holds, a domain that names a local address, and a skipped DNS check", () => {
    const listening = 'LISTEN 0 4096 *:80 *:* users:(("caddy",pid=4242,fd=7))';
    const own = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_SS_80: listening, FAKE_SS_443: listening, FAKE_OURS: "c1" } });
    expect(own.fixes).toEqual([]);
    expect(own.stdout).toContain("  ok    ports 80 and 443: held by this install");
    const local = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_DNS: "10.0.0.5" } });
    expect(local.stdout).toContain("DNS: bots.example.com points at this server (10.0.0.5)");
    const skipped = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_DNS: "198.51.100.9", DMZ_INSTALL_SKIP_DNS: "1" } });
    expect(skipped.fixes).toEqual([]);
    expect(skipped.stdout).toContain("note  The DNS record of bots.example.com was not checked, as asked.");
  });

  it("refuses a domain or an email that is not one, and an argument it does not know, before anything else", () => {
    for (const [args, sentence] of [
      [["--domain", "https://bots.example.com"], "is not a domain name"],
      [["--domain", "localhost"], "is not a full domain name"],
      // Who signs in is no longer a list in .env (2026-12-12-09, E2): --owner-email makes the first owner, and nothing else.
      [["--domain", "bots.example.com", "--email", "owner@example.com"], "Unknown option --email"],
      [["--domain", "bots.example.com", "--owner-email", "owner at example.com"], "owner at example.com is not an e-mail address"],
      [["--domain", "bots.example.com", "code;rm"], "Unexpected argument code;rm"],
      [["--domain", "bots.example.com", "--dir", "relative"], "--dir needs a full path"],
      // The backup's unit runs `$INSTALL_DIR/backup.sh --dir $INSTALL_DIR`: a space would split it (#10's suggestion 2).
      [["--domain", "bots.example.com", "--dir", "/opt/dmz bot"], "--dir may hold only letters, digits, / . _ and -."],
      [["--frobnicate"], "Unknown option --frobnicate"],
      // The bots always run in the sandbox (2026-12-12-09, Q62).
      [["--domain", "bots.example.com", "--no-sandbox"], "The installer no longer takes --no-sandbox"],
    ] as const) {
      const result = run([...args]);
      expect(result.stderr).toContain(sentence);
      expect(result.status).toBe(1);
      expect(result.calls).toEqual([]);
    }
  });

  it("refuses an install folder with a space from DMZ_INSTALL_DIR too, before anything runs", () => {
    const result = run([...INSTALL], { env: { DMZ_INSTALL_DIR: "/opt/dmz bot" } });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--dir may hold only letters, digits, / . _ and -.");
    expect(result.calls).toEqual([]);
  });

  it("installs only as root, and only once every check passes", () => {
    const user = run([...INSTALL], { env: { FAKE_UID: "1000" } });
    expect(user.stderr).toContain("Please run this as root: put sudo before sh, like this: curl -fsSL https://raw.githubusercontent.com/XxxPhEnOmxxX/DmzBot/main/deploy/install.sh | sudo sh -s -- --domain bots.example.com");
    expect(user.calls).toEqual([]);
    const small = run([...INSTALL], { env: { FAKE_CPUS: "1" } });
    expect(small.status).toBe(1);
    expect(small.stderr).toContain("This server is not ready: fix the 1 line(s) marked FIX above, then run this again. Nothing was changed.");
    expect(small.docker.filter((call) => !READS.test(call))).toEqual([]);
    expect(existsSync(small.install)).toBe(false);
  });

  it("never installs Docker unasked", () => {
    const result = run([...INSTALL], { without: ["docker"] });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Docker isn't installed. Install it with: curl -fsSL https://get.docker.com | sudo sh  and then run this again, or run this again with --install-docker.");
    expect(result.calls.some((call) => call.includes("get.docker.com -o"))).toBe(false);
    expect(existsSync(result.install)).toBe(false);
    const asked = run([...INSTALL, "--install-docker"], { without: ["docker"] });
    expect(asked.calls.some((call) => call.includes("https://get.docker.com -o"))).toBe(true);
    expect(asked.stderr).toContain("Docker's install script could not be downloaded.");
  });

  it("installs under one folder, pinned to the version named, and says how the first owner signs in", () => {
    const result = run([...INSTALL]);
    expect(result.all).toContain("DmzBot is running at https://bots.example.com");
    expect(result.status).toBe(0);
    expect(readFileSync(join(result.install, ".env"), "utf8")).toContain(`DOMAIN=bots.example.com\nDMZ_IMAGE=${IMAGE}\n`);
    expect(readFileSync(join(result.install, ".env"), "utf8")).not.toContain("DMZ_SIGNIN_");
    expect(statSync(join(result.install, ".env")).mode & 0o777).toBe(0o600);
    expect(statSync(join(result.install, "data")).mode & 0o777).toBe(0o700);
    for (const file of ["compose.yaml", "Caddyfile", "install.env", "caddy/data", "caddy/config"]) expect(existsSync(join(result.install, file)), file).toBe(true);
    const changes = result.docker.filter((call) => !READS.test(call) && !call.includes(" ps -q dmz") && !call.startsWith("docker inspect"));
    expect(changes).toEqual([
      "docker login ghcr.io -u dmzbot --password-stdin",
      "docker compose pull -q",
      `docker image inspect -f {{json .Config.Env}} ${IMAGE}`,
      `docker run --rm --network none --entrypoint id ${IMAGE} -u`,
      `docker run --rm --network none --entrypoint id ${IMAGE} -g`,
      `docker run --rm --network none --entrypoint id ${CADDY_IMAGE} -u`,
      `docker run --rm --network none --entrypoint id ${CADDY_IMAGE} -g`,
      "docker compose up -d --remove-orphans",
      "docker compose exec -T dmz node dist-server/bot-box/box-check.js --public=none",
    ]);
    // Not a terminal, as here: the owner's link is not made, so no log holds it; the output says why and how to make it.
    expect(result.stdout).toContain(`  cd ${result.install} && sudo docker compose exec dmz dmzbot owner create --email ${OWNER}`);
    expect(result.stdout).toContain("(The link is not made here because this output is not a terminal");
    expect(result.docker.some((call) => call.includes("owner create"))).toBe(false);
    expect(result.all).not.toContain(OWNER_LINK);
    expect(result.stdout).not.toContain("emailed code as");
    expect(result.stdout).toContain(`Your data: ${result.install}/data`);
  });

  it("run again, it repairs its own files and keeps the person's settings and data", () => {
    const first = run([...INSTALL]);
    expect(first.status).toBe(0);
    const env = join(first.install, ".env");
    writeFileSync(env, `${readFileSync(env, "utf8")}DMZ_SIGNIN_SMTP_URL=smtps://mail.example.com\n`);
    writeFileSync(join(first.install, "data", "messages.db"), "chats");
    writeFileSync(join(first.install, "compose.yaml"), "broken");
    const before = statSync(join(first.install, "data"));
    const listening = 'LISTEN 0 4096 *:80 *:* users:(("caddy",pid=4242,fd=7))';
    const second = run(["--version", "0.1.152"], { env: { FAKE_SS_80: listening, FAKE_SS_443: listening, FAKE_OURS: "c1" } }, { dir: first.dir });
    expect(second.all).toContain("DmzBot is running at https://bots.example.com");
    expect(second.status).toBe(0);
    // The limits the first run sized stay where they were: a run again keeps a value already set.
    expect(readFileSync(env, "utf8").split("\n").filter((line) => /^[A-Z_]+=/.test(line))).toEqual([
      "DMZ_MEM_LIMIT=6886m", "DMZ_CPUS=4", "DATA_QUOTA_GB=25", "DMZ_SIGNIN_SMTP_URL=smtps://mail.example.com", "DOMAIN=bots.example.com", `DMZ_IMAGE=${IMAGE}`, `CADDY_IMAGE=${CADDY_IMAGE}`, "COMPOSE_FILE=compose.yaml:compose.box.yaml",
    ]);
    expect(readFileSync(join(first.install, "compose.yaml"), "utf8")).toContain("name: dmzbot");
    expect(readFileSync(join(first.install, "data", "messages.db"), "utf8")).toBe("chats");
    const after = statSync(join(first.install, "data"));
    expect([after.mode, after.uid, after.gid]).toEqual([before.mode, before.uid, before.gid]);
    expect(second.docker.some((call) => call.includes("--entrypoint id"))).toBe(false);
    // The new release's images were verified at the new release's tag.
    expect(second.calls.filter((call) => call.startsWith("cosign verify")).every((call) => call.includes("docker.yml@refs/tags/v0.1.152"))).toBe(true);
  });

  it("says so when the server does not come up", () => {
    const sick = run([...INSTALL], { env: { FAKE_HEALTH: "starting", DMZ_INSTALL_HEALTH_WAIT_S: "10" } });
    expect(sick.status).toBe(1);
    expect(sick.stderr).toContain("DmzBot started but did not report healthy within 10 seconds.");
  });

  it("says so when HTTPS does not answer", () => {
    const noCertificate = run([...INSTALL], { env: { FAKE_HTTPS: "", DMZ_INSTALL_HTTPS_WAIT_S: "10" } });
    expect(noCertificate.status).toBe(1);
    expect(noCertificate.stderr).toContain("DmzBot is running, but https://bots.example.com did not answer within 10 seconds, usually because the certificate could not be issued.");
    expect(noCertificate.all).not.toContain("DmzBot is running at");
  });

  // Through Caddy, the server in server mode says only {"ok":true} (Q235); what it tells its own machine, or a page
  // that merely names DmzBot, is not that.
  it.each(['{"app":"dmzbot","pid":7}', '{"ok":false}', "<html>dmzbot</html>", '{"ok":true}x'])("does not take %s over HTTPS for the server's answer", (body) => {
    const other = run([...INSTALL], { env: { FAKE_HTTPS: body, DMZ_INSTALL_HTTPS_WAIT_S: "5" } });
    expect(other.status).toBe(1);
    expect(other.stderr).toContain("DmzBot is running, but https://bots.example.com did not answer within 5 seconds");
  });

  it("gives what it makes fixed modes whatever the umask it is started with, and closes a folder others could change", () => {
    const mode = (path: string) => statSync(path).mode & 0o777;
    const first = run([...INSTALL], { umask: "000" });
    expect(first.status, first.all).toBe(0);
    const expected: Record<string, number> = {
      "": 0o755, "compose.yaml": 0o644, Caddyfile: 0o644, ".env": 0o600, "install.env": 0o600, data: 0o700, "update.sh": 0o755,
      caddy: 0o755, "caddy/data": 0o755, "caddy/config": 0o755, lib: 0o755, "lib/caddyfile.sh": 0o644, "Caddyfile.template": 0o644,
    };
    for (const [path, want] of Object.entries(expected)) expect(mode(join(first.install, path)).toString(8), path || "the install's folder").toBe(want.toString(8));
    chmodSync(first.install, 0o777);
    chmodSync(join(first.install, "data"), 0o777);
    const again = run([], { umask: "000" }, { dir: first.dir });
    expect(again.status, again.all).toBe(0);
    expect(mode(first.install)).toBe(0o755);
    expect(mode(join(first.install, "data"))).toBe(0o755);
    expect(again.stdout).toContain(`  note  ${first.install} could be changed by others on this server; now only its owner can change it.`);
    // A folder its owner made tighter keeps its mode; a link to the folder is judged by the folder, not the link.
    chmodSync(first.install, 0o700);
    const tight = run([], { umask: "000" }, { dir: first.dir });
    expect(tight.status, tight.all).toBe(0);
    expect(mode(first.install)).toBe(0o700);
    expect(tight.stdout).not.toContain("could be changed by others");
    chmodSync(first.install, 0o755);
    const real = join(first.dir, "elsewhere");
    renameSync(first.install, real);
    symlinkSync(real, first.install);
    const linked = run([], { umask: "000" }, { dir: first.dir });
    expect(linked.status, linked.all).toBe(0);
    expect(linked.stdout).not.toContain("could be changed by others");
    expect(mode(real)).toBe(0o755);
  });

  it("--uninstall stops the server and keeps the data, saying where it is", () => {
    const nothing = run(["--uninstall"]);
    expect(nothing.stderr).toContain("DmzBot isn't installed in");
    const installed = run([...INSTALL]);
    writeFileSync(join(installed.install, "data", "messages.db"), "chats");
    const result = run(["--uninstall"], { env: { FAKE_CONNECTOR: "c9" } }, { dir: installed.dir });
    expect(result.status).toBe(0);
    expect(result.docker).toEqual([
      "docker compose down --remove-orphans",
      "docker ps -aq --filter name=dmzbot-connector",
    ]);
    expect(result.stdout).toContain(`Your data is kept in ${result.install}/data, your settings in ${result.install}/.env and the HTTPS certificates in ${result.install}/caddy.`);
    expect(result.stdout).toContain("This command never deletes your data.");
    expect(result.stdout).toContain("This server is still connected to DmzBot.");
    expect(readFileSync(join(result.install, "data", "messages.db"), "utf8")).toBe("chats");
    for (const file of [".env", "compose.yaml", "Caddyfile"]) expect(existsSync(join(result.install, file)), file).toBe(true);
    expect(script).not.toMatch(/down[^\n]*(-v\b|--volumes)/);
    expect(script.split("\n").filter((line) => /\brm -r/.test(line) && !line.includes("To delete it yourself"))).toEqual([]);
  });

  it("prepares the server for the bots' sandbox with the repository's own files, starts with its settings, and checks that it holds", () => {
    const result = run([...INSTALL]);
    expect(result.status).toBe(0);
    for (const path of ["deploy/box/prepare-host.sh", "deploy/box/compose.box.yaml", "deploy/box/profiles/seccomp-dmz-home.json", "deploy/box/profiles/dmz-home-narrow.apparmor"]) {
      expect(result.calls.some((call) => call.startsWith("curl ") && call.includes(`${SOURCE}/${path} -o `)), path).toBe(true);
    }
    expect(result.calls).toContain(`prepare-host profiles=${result.install}/box/profiles`);
    expect(readFileSync(join(result.install, ".env"), "utf8")).toContain("COMPOSE_FILE=compose.yaml:compose.box.yaml\n");
    expect(readFileSync(join(result.install, "compose.box.yaml"), "utf8")).toBe("the repository file\n");
    expect(result.calls.indexOf(`prepare-host profiles=${result.install}/box/profiles`)).toBeLessThan(result.calls.indexOf("docker compose up -d --remove-orphans"));
    expect(result.stdout).toContain("The bots' sandbox is on: a bot cannot read the server's settings, keys or database, or other bots' work folders.");
    // What it does not separate is said as plainly (docs/bot-box.md, Limits).
    expect(result.stdout).toContain("note  Bots on this server share one home folder for their AI engines, so a bot can read what other bots' engines keep there (their conversation history and settings), and the bots' web browser runs outside the sandbox.");
    expect(result.calls).not.toContain("docker compose stop dmz");
    for (const word of ["security_opt", "seccomp=", "apparmor="]) expect(script, word).not.toContain(word);
  });

  it("says so, stops the server it started, and does not finish, when the sandbox does not hold", () => {
    const failed = run([...INSTALL], { env: { FAKE_BOX_CHECK: BOX_FAILED } });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain("DmzBot's sandbox self-check did not show that a bot cannot read the server's settings (config-hidden)");
    expect(failed.stderr).toContain("DmzBot was stopped, so no bot runs until this is fixed. To see why: cd ");
    expect(failed.calls.indexOf("docker compose stop dmz")).toBeGreaterThan(failed.calls.indexOf("docker compose up -d --remove-orphans"));
    expect(failed.all).not.toContain("DmzBot is running at");
  });

  it("takes a sandbox self-check without an answer as one that does not hold", () => {
    const silent = run([...INSTALL], { env: { FAKE_BOX_CHECK: '{"box":"bwrap","failed":[],"results":[]}' } });
    expect(silent.status).toBe(1);
    expect(silent.stderr).toContain("DmzBot's bots' sandbox gave no answer to its self-check");
    expect(silent.calls).toContain("docker compose stop dmz");
    const off = run([...INSTALL], { env: { FAKE_BOX_CHECK: '{"box":"off","reason":"userns-refused"}' } });
    expect(off.stderr).toContain("gave no answer to its self-check");
  });

  it("says so and starts nothing when the server cannot be prepared for the sandbox", () => {
    const refused = run([...INSTALL], { env: { FAKE_PREPARE: "1" } });
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("This server could not be prepared for the bots' sandbox (the reason is above).");
    expect(refused.docker).not.toContain("docker compose up -d --remove-orphans");
    const unpublished = run([...INSTALL], { env: { FAKE_SOURCE: "no-sandbox" } });
    expect(unpublished.status).toBe(1);
    expect(unpublished.stderr).toContain(`The files that prepare this server for the bots' sandbox could not be downloaded from ${SOURCE}.`);
    expect(unpublished.docker).not.toContain("docker compose up -d --remove-orphans");
  });

  const box = (results: { id: string; ok: boolean; detail: string; severity?: string }[]) => JSON.stringify({
    box: "bwrap", bridge: "socat", mutate: [], passed: results.filter((result) => result.ok).length, total: results.length,
    failed: results.filter((result) => !result.ok).map((result) => result.id), results, skipped: [], durationMs: 109,
  });
  const hidden = { id: "config-hidden", ok: true, detail: "ENOENT" };

  it("warns on the same checks as the server, which never refuses bots over them (shared/bot-sandbox.ts)", () => {
    const listed = /SANDBOX_WARN_ONLY="([^"]*)"/.exec(script)?.[1]?.split(" ") ?? [];
    expect(listed).toEqual([...BOX_WARN_ONLY_CHECKS]);
  });

  it.each(["keyring-denied", "hostname-private", "cpu-list-readable", "fly-api-hidden", "egress-public-allowed", "nested-userns-blocked"])("goes on with a warning when only %s fails, showing what the check said", (id) => {
    const result = run([...INSTALL], { env: { FAKE_BOX_CHECK: box([hidden, { id, ok: false, detail: "exit null" }]) } });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`  note  The sandbox's self-check did not pass ${id} (exit null), a check that only warns: bots are still kept from the server's settings and keys.`);
    expect(result.stdout).toContain("The bots' sandbox is on:");
    expect(result.all).toContain("DmzBot is running at https://bots.example.com");
  });

  it.each([
    "messages-db-hidden", "data-dir-empty", "other-bot-folder-hidden", "other-task-folder-hidden", "secret-not-on-disk", "tmp-private", "engine-read-only",
    "secret-not-in-env", "other-env-unreadable", "other-pid-hidden", "server-pid-hidden", "host-loopback-unreachable", "no-direct-internet", "harness-other-refused",
    "egress-loopback-refused", "egress-metadata-refused", "egress-private-refused", "no-provider-key-in-env", "broker-key-not-on-disk", "broker-wrong-token-refused",
    "broker-other-grant-refused", "own-cwd-rw", "bot-folder-rw", "engine-runs", "harness-internal-allowed", "broker-call-works", "base-url-is-broker",
    "a-check-added-next-year",
  ])("stops when %s fails", (id) => {
    const result = run([...INSTALL], { env: { FAKE_BOX_CHECK: box([{ id, ok: false, detail: "sees 4 entries" }, hidden, { id: "keyring-denied", ok: false, detail: "exit null" }]) } });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`DmzBot's bots' sandbox failed its self-check: ${id} (sees 4 entries). Bots are not safely separated from the server. DmzBot was stopped`);
    expect(result.calls).toContain("docker compose stop dmz");
    expect(result.stdout).toContain("  note  The sandbox's self-check did not pass keyring-denied (exit null), a check that only warns");
    expect(result.all).not.toContain("DmzBot is running at");
  });

  it("stops when config.json is readable, and takes a check's own severity over its list", () => {
    const readable = run([...INSTALL], { env: { FAKE_BOX_CHECK: box([{ id: "config-hidden", ok: false, detail: "read 212 bytes" }]) } });
    expect(readable.status).toBe(1);
    expect(readable.stderr).toContain("did not show that a bot cannot read the server's settings (config-hidden)");
    const marked = run([...INSTALL], { env: { FAKE_BOX_CHECK: box([hidden, { id: "keyring-denied", ok: false, detail: "EACCES", severity: "must" }, { id: "new-soft-check", ok: false, detail: "slow", severity: "warn" }]) } });
    expect(marked.status).toBe(1);
    expect(marked.stderr).toContain("failed its self-check: keyring-denied (EACCES). Bots are not safely separated");
    expect(marked.stdout).toContain("  note  The sandbox's self-check did not pass new-soft-check (slow), a check that only warns");
    expect(script.match(/keyring-denied/g)).toHaveLength(1);
  });

  it("takes the sandbox's files and update.sh from the source named, and from nowhere else", () => {
    const named = run([...INSTALL]);
    expect(named.stdout).toContain(`  note  The sandbox's files are ${SOURCE}.`);
    expect(named.stdout).toContain(`  note  update.sh is ${SOURCE}.`);
    expect(named.calls.some((call) => call.includes(`${FILES}/main/`))).toBe(false);
    const copy = run([...INSTALL], { env: { DMZ_INSTALL_SOURCE: "https://mirror.example.test/dmz" } });
    expect(copy.status).toBe(1);
    // The signature checker is the first file asked for: nothing else is fetched, and nothing from the repository's own address.
    expect(copy.calls.some((call) => call.includes("https://mirror.example.test/dmz/deploy/lib/verify.sh -o "))).toBe(true);
    expect(copy.calls.some((call) => call.includes(FILES) && call.includes(" -o "))).toBe(false);
  });

  it("never leaves the sandbox out: refuses a version without it, and puts back an install that had opted out", () => {
    // A version without the sandbox would run the bots unconfined (2026-12-12-09, Q62): refused, also on a new install.
    const old = run([...INSTALL], { env: { FAKE_IMAGE_ENV: '["PATH=/usr/bin","HOME=/data"]' } });
    expect(old.status).toBe(1);
    expect(old.stderr).toContain("has no bots' sandbox, so it would run them without it.");
    expect(old.stderr).not.toContain("--no-sandbox");
    expect(old.docker).not.toContain("docker compose up -d --remove-orphans");
    // An install that opted out before (--no-sandbox, compose.nobox.yaml): run again, the sandbox is back on and the record
    // of the opt-out is gone. A run that fails before the sandbox's settings are in place keeps the file .env still names.
    const first = run([...INSTALL]);
    const env = join(first.install, ".env");
    writeFileSync(env, readFileSync(env, "utf8").replace("COMPOSE_FILE=compose.yaml:compose.box.yaml", "COMPOSE_FILE=compose.yaml:compose.nobox.yaml"));
    writeFileSync(join(first.install, "compose.nobox.yaml"), 'services:\n  dmz:\n    environment:\n      DMZ_BOT_BOX: "0"\n');
    for (const failing of [{ FAKE_PREPARE: "1" }, { FAKE_SOURCE: "missing" }]) {
      const broken = run([], { env: failing }, { dir: first.dir });
      expect(broken.status).toBe(1);
      expect(broken.stderr).not.toContain("--no-sandbox");
      expect(readFileSync(env, "utf8")).toContain("COMPOSE_FILE=compose.yaml:compose.nobox.yaml\n");
      expect(existsSync(join(first.install, "compose.nobox.yaml"))).toBe(true);
    }
    const again = run([], {}, { dir: first.dir });
    expect(again.status).toBe(0);
    expect(readFileSync(env, "utf8")).toContain("COMPOSE_FILE=compose.yaml:compose.box.yaml\n");
    expect(existsSync(join(first.install, "compose.nobox.yaml"))).toBe(false);
  });

  it("never moves an install whose bots run in the sandbox to a version without it, and never restarts it to do so", () => {
    const boxed = run([...INSTALL]);
    const older = run(["--version", "0.1.150"], { env: { FAKE_IMAGE_ENV: '["PATH=/usr/bin","HOME=/data"]', FAKE_RUNNING_IMAGE: "ghcr.io/xxxphenomxxx/dmzbot:v0.1.151" } }, { dir: boxed.dir });
    expect(older.status).toBe(1);
    // .env names the image that runs, not the one without the sandbox.
    expect(readFileSync(join(boxed.install, ".env"), "utf8")).toContain("DMZ_IMAGE=ghcr.io/xxxphenomxxx/dmzbot:v0.1.151\n");
    expect(readFileSync(join(boxed.install, ".env"), "utf8")).not.toContain("v0.1.150");
    expect(older.stderr).toContain(`This install runs its bots in the sandbox, and ${IMAGE} has none, so it would run them without it. The server was not restarted.`);
    expect(older.docker).not.toContain("docker compose up -d --remove-orphans");
    expect(readFileSync(join(boxed.install, ".env"), "utf8")).toContain("COMPOSE_FILE=compose.yaml:compose.box.yaml\n");
    // A stopped server's container still names its image (compose ps -a); with no container at all, .env goes back to
    // what it named before this run.
    const stopped = run(["--version", "0.1.150"], { env: { FAKE_IMAGE_ENV: '["PATH=/usr/bin","HOME=/data"]', FAKE_RUNNING_IMAGE: "ghcr.io/xxxphenomxxx/dmzbot:v0.1.152" } }, { dir: boxed.dir });
    expect(stopped.status).toBe(1);
    expect(stopped.docker).toContain("docker compose ps -a -q dmz");
    expect(readFileSync(join(boxed.install, ".env"), "utf8")).toContain("DMZ_IMAGE=ghcr.io/xxxphenomxxx/dmzbot:v0.1.152\n");
    const gone = run(["--version", "0.1.150"], { env: { FAKE_IMAGE_ENV: '["PATH=/usr/bin","HOME=/data"]', FAKE_CONTAINER: "" } }, { dir: boxed.dir });
    expect(gone.status).toBe(1);
    expect(readFileSync(join(boxed.install, ".env"), "utf8")).toContain("DMZ_IMAGE=ghcr.io/xxxphenomxxx/dmzbot:v0.1.152\n");
    expect(readFileSync(join(boxed.install, ".env"), "utf8")).not.toContain("v0.1.150");
  });

  it("reads the image's sandbox marker as update.sh does, and still takes the old one", () => {
    const marker = (text: string) => /image_has_sandbox\(\) \{\n(?:.*\n){2}/.exec(text)?.[0];
    expect(marker(script)).toContain(`*'"DMZ_SERVER_IMAGE=1"'* | *'"DMZ_IMAGE=server"'*) return 0 ;;`);
    expect(marker(readFileSync(join(ROOT, "deploy", "update.sh"), "utf8"))).toBe(marker(script));
    const legacy = run([...INSTALL], { env: { FAKE_IMAGE_ENV: '["PATH=/usr/bin","DMZ_IMAGE=server"]' } });
    expect(legacy.status).toBe(0);
    expect(readFileSync(join(legacy.install, ".env"), "utf8")).toContain("COMPOSE_FILE=compose.yaml:compose.box.yaml\n");
  });

  it("refuses to prepare the sandbox under a Docker that applies neither AppArmor nor seccomp", () => {
    const bare = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_SECURITY: '["name=cgroupns"]' } });
    expect(bare.status).toBe(1);
    expect(bare.fixes).toEqual(['Docker on this server does not confine containers with AppArmor and seccomp (["name=cgroupns"]), which the bots\' sandbox needs. Install the current Docker with: curl -fsSL https://get.docker.com | sudo sh  and run this again.']);
  });

  it("--uninstall takes the host's preparation back with the installed prepare-host.sh", () => {
    const installed = run([...INSTALL]);
    const prepared = run(["--uninstall"], { files: { "etc/dmzbot/seccomp-dmz-home.json": "{}" } }, { dir: installed.dir });
    expect(prepared.status).toBe(0);
    expect(prepared.calls).toContain(`prepare-host --remove profiles=`);
    expect(prepared.calls.indexOf("docker compose down --remove-orphans")).toBeLessThan(prepared.calls.indexOf("prepare-host --remove profiles="));
    // A host the installer never prepared: nothing to take back.
    const never = run(["--uninstall"], {}, { dir: installed.dir });
    expect(never.status).toBe(0);
    expect(never.calls.some((call) => call.startsWith("prepare-host"))).toBe(false);
  });

  it("places update.sh as the repository has it, names it as the way to update, and keeps the version it pinned", () => {
    const first = run([...INSTALL]);
    expect(first.calls.some((call) => call.includes(`${SOURCE}/deploy/update.sh -o `))).toBe(true);
    expect(readFileSync(join(first.install, "update.sh"), "utf8")).toBe("the repository file\n");
    expect(statSync(join(first.install, "update.sh")).mode & 0o777).toBe(0o755);
    expect(first.stdout).toContain(`To update later, with a backup first and a way back:  sudo ${first.install}/update.sh`);
    const env = join(first.install, ".env");
    const pin = `ghcr.io/xxxphenomxxx/dmzbot@sha256:${"a".repeat(64)}`;
    writeFileSync(env, readFileSync(env, "utf8").replace(`DMZ_IMAGE=${IMAGE}`, `DMZ_IMAGE=${pin}`));
    const again = run([], { bare: true }, { dir: first.dir });
    expect(again.status).toBe(0);
    expect(again.stdout).toContain("  ok    version: the one update.sh pinned here; it stays until update.sh changes it");
    expect(readFileSync(env, "utf8")).toContain(`DMZ_IMAGE=${pin}\n`);
    expect(readFileSync(env, "utf8")).not.toContain(IMAGE);
    // What was pinned was verified when it was pinned: a run again that names no version checks and downloads nothing new.
    expect(again.calls.some((call) => call.startsWith("cosign "))).toBe(false);
    // Without the source there are no sandbox files either, and the bots always run in the sandbox: the install stops.
    const unpublished = run([...INSTALL], { env: { FAKE_SOURCE: "missing" } });
    expect(unpublished.status).toBe(1);
    expect(existsSync(join(unpublished.install, "update.sh"))).toBe(false);
  });

  it("adds the Update server button with update-runner.sh, before the server starts, and says when it could not", () => {
    const first = run([...INSTALL]);
    expect(first.calls.some((call) => call.includes(`${SOURCE}/deploy/update-runner.sh -o `))).toBe(true);
    const ids = `${process.getuid?.()}:${process.getgid?.()}`;
    const button = first.calls.findIndex((call) => call === `update-runner --install --dir ${first.install} --user ${ids} --no-restart`);
    expect(button).toBeGreaterThan(-1);
    expect(button).toBeLessThan(first.calls.indexOf("docker compose up -d --remove-orphans"));
    expect(first.stdout).toContain("  note  The app can update this server: Settings, Updates, Update server.");
    const compose = readFileSync(join(first.install, "compose.yaml"), "utf8");
    expect(compose).toContain("      - /var/lib/dmzbot-update/request:/run/dmz-update/request\n      - /var/lib/dmzbot-update/status:/run/dmz-update/status:ro\n");
    const refused = run([...INSTALL], { env: { FAKE_RUNNER: "1" } });
    expect(refused.status).toBe(0);
    expect(refused.stdout).toContain(`Update it with: sudo ${refused.install}/update.sh`);
    const removed = run(["--uninstall"], {}, { dir: first.dir });
    expect(removed.calls).toContain(`update-runner --remove --dir ${first.install}`);
  });

  it("writes the server's settings the manual Compose setup uses", () => {
    const result = run([...INSTALL]);
    const manual = readFileSync(join(ROOT, "deploy", "docker-compose.yml"), "utf8");
    const written = readFileSync(join(result.install, "compose.yaml"), "utf8");
    const settings = (text: string) => [...text.matchAll(/^ {6}(DMZ_[A-Z_]+:.*)$/gm)].map((match) => match[1]);
    expect(settings(written)).toEqual(settings(manual));
    // The mail server is passed only when .env sets it: an empty one would still be set. The sign-in lists are gone (E2).
    for (const name of ["DMZ_SIGNIN_SMTP_URL", "DMZ_SIGNIN_SMTP_FROM"]) expect(settings(written)).toContain(`${name}:`);
    for (const name of ["DMZ_SIGNIN_EMAILS", "DMZ_SIGNIN_MEMBER_EMAILS"]) for (const text of [written, manual]) expect(text).not.toContain(name);
    // The one assertion of the mode line: it leaves at step 5.2 of 2026-12-14-26, a dead variable after step 4b.1 (E3).
    for (const text of [written, manual]) expect(text).not.toContain("DMZ_MODE");
    expect(settings(written)).toContain("DMZ_PUBLIC_URL: https://${DOMAIN}");
    // Memory, CPU and process limits on both services (ADR 0005 §1.2), and the webhook port never published (A5).
    for (const text of [written, manual]) {
      for (const service of ["dmz", "caddy"]) {
        const block = new RegExp(`^ {2}${service}:\\n((?: {4}.*\\n|\\n)*)`, "m").exec(text)?.[1] ?? "";
        for (const key of ["mem_limit", "cpus", "pids_limit"]) expect(block, `${service} ${key}`).toMatch(new RegExp(`^ {4}${key}: \\S`, "m"));
      }
      expect(text).not.toMatch(/^\s*- "?(?:[0-9.]+:)?8800:/m);
    }
    for (const line of [`test: ["CMD-SHELL", "curl -sf --max-time 4 --unix-socket /run/dmzbot/http.sock http://localhost/api/health | grep -qxF '{\\"ok\\":true}'"]`, "init: true", "shm_size: 512m",
      "- edge:/run/dmzbot", "type: tmpfs"]) {
      expect(written).toContain(line);
      expect(manual).toContain(line);
    }
    // Caddy in the server's network stayed in the old one whenever the server restarted alone, with HTTPS refused. It is in
    // the host's, so that it sees the real address of each client, IPv6 too (Docker's proxy shows the bridge's), and its
    // ports are the host's: nothing is published, and the host's firewall governs them.
    for (const text of [written, manual]) {
      expect(text).not.toContain("service:dmz");
      const caddy = new RegExp("^ {2}caddy:\\n((?: {4}.*\\n|\\n)*)", "m").exec(text)?.[1] ?? "";
      expect(caddy).toMatch(/^ {4}network_mode: host$/m);
      expect(caddy).not.toMatch(/^ {4}ports:/m);
      expect(text).not.toMatch(/^\s*- "?(?:[0-9.]+:)?(?:80|443):/m);
    }
    expect(written).toContain("- ./data:/data");
    expect(written).not.toContain("build:");
  });
});

describe("the data folder's own file system (DATA_QUOTA_GB)", () => {
  const sysroot = (result: { dir: string }) => join(result.dir, "sysroot");
  const unitOf = (install: string) => `${`${install}/data`.replace(/^\//, "").replace(/\//g, "-")}.mount`;

  it("puts the data folder on an ext4 image of its own, sized by the free disk, mounted by systemd before Docker", () => {
    // 80 GB free: (80 - 5) / 3 = 25 GB, below the 50 GB cap.
    const result = run([...INSTALL]);
    expect(result.status, result.all).toBe(0);
    const image = join(sysroot(result), "var", "lib", "dmzbot", "data.img");
    expect(result.calls).toContain(`fallocate -l 25G ${image}`);
    expect(result.calls).toContain(`mkfs.ext4 -q -F -m 0 -L dmzbot-data ${image}`);
    expect(readFileSync(join(result.install, ".env"), "utf8")).toContain("DATA_QUOTA_GB=25\n");
    const unit = readFileSync(join(sysroot(result), "etc", "systemd", "system", unitOf(result.install)), "utf8");
    for (const line of ["What=/var/lib/dmzbot/data.img", `Where=${result.install}/data`, "Type=ext4", "Options=loop"]) expect(unit).toContain(`${line}\n`);
    expect(readFileSync(join(sysroot(result), "etc", "systemd", "system", "docker.service.d", "dmzbot-data.conf"), "utf8")).toContain(`RequiresMountsFor=${result.install}/data\n`);
    expect(result.calls).toContain(`systemctl enable --now ${unitOf(result.install)}`);
    // Mounted before the server starts on it.
    expect(result.calls.findIndex((call) => call.startsWith("systemctl enable --now"))).toBeLessThan(result.calls.indexOf("docker compose up -d --remove-orphans"));
    expect(result.stdout).toContain("ok    data disk: 25 GB of its own");
  });

  it("caps the default at 50 GB, refuses under 10 GB, and keeps a value written before", () => {
    const big = run([...INSTALL], { env: { FAKE_FREE_GB: "500" } });
    expect(readFileSync(join(big.install, ".env"), "utf8")).toContain("DATA_QUOTA_GB=50\n");
    const small = run(["--check", "--domain", "bots.example.com"], { env: { FAKE_FREE_GB: "34" } });
    expect(small.status).toBe(1);
    expect(small.fixes).toContain("This server has 34 GB free, and DmzBot's data needs a file system of at least 10 GB, with room beside it for an update's copy and a backup (35 GB in all). Free some space or add a disk.");
    // Run again on a fuller disk, already mounted: the size written stays, and nothing is made again.
    const again = run([], { env: { FAKE_FREE_GB: "30" } }, { dir: big.dir });
    expect(again.status, again.all).toBe(0);
    expect(readFileSync(join(big.install, ".env"), "utf8")).toContain("DATA_QUOTA_GB=50\n");
    expect(again.calls.some((call) => call.startsWith("fallocate") || call.startsWith("mkfs"))).toBe(false);
  });

  it("refuses a size the free disk cannot hold with an update's copy and a backup", () => {
    const result = run([...INSTALL], { env: { FAKE_FREE_GB: "100", DATA_QUOTA_GB: "40" } });
    expect(result.status).toBe(1);
    expect(result.fixes).toContain("DATA_QUOTA_GB=40 needs 125 GB free (the file system, an update's copy and a backup, and 5 GB beside them), and this server has 100 GB. Lower it or free some space.");
    expect(result.calls.some((call) => call.startsWith("fallocate"))).toBe(false);
  });

  it("formats DATA_DISK only when it holds nothing, and then ignores DATA_QUOTA_GB, saying so", () => {
    const disk = run([...INSTALL], { env: { DATA_DISK: "/dev/sdb", DATA_QUOTA_GB: "30", FAKE_DISK_BYTES: String(20 * 1024 ** 3) } });
    expect(disk.status, disk.all).toBe(0);
    expect(disk.calls).toContain("mkfs.ext4 -q -F -m 0 -L dmzbot-data /dev/sdb");
    expect(disk.calls.some((call) => call.startsWith("fallocate"))).toBe(false);
    expect(readFileSync(join(sysroot(disk), "etc", "systemd", "system", unitOf(disk.install)), "utf8")).toContain("What=/dev/sdb\n");
    expect(disk.stdout).toContain("note  DATA_DISK is set, so the data's size is that disk's (20 GB): DATA_QUOTA_GB=30 is not used.");
    const used = run([...INSTALL], { env: { DATA_DISK: "/dev/sdb", FAKE_BLKID: '/dev/sdb: UUID="1" TYPE="ext4"' } });
    expect(used.status).toBe(1);
    expect(used.fixes).toContain('DATA_DISK=/dev/sdb already holds something (/dev/sdb: UUID="1" TYPE="ext4"). The installer formats only an empty disk, with no file system or partitions: name another, or empty it yourself.');
    expect(used.calls.some((call) => call.startsWith("mkfs"))).toBe(false);
  });

  it("refuses a data folder with files that is not on its own file system, and moves nothing", () => {
    const first = run([...INSTALL]);
    rmSync(join(first.dir, "calls.log.mounted"));
    writeFileSync(join(first.install, "data", "messages.db"), "chats");
    const again = run([], {}, { dir: first.dir });
    expect(again.status).toBe(1);
    expect(again.stderr).toContain(`${first.install}/data has files and is not on a file system of its own. Nothing was moved: move them out, or empty the folder, and run this again.`);
    expect(readFileSync(join(first.install, "data", "messages.db"), "utf8")).toBe("chats");
    expect(again.calls.some((call) => call.startsWith("mkfs") || call.startsWith("systemctl enable"))).toBe(false);
  });
});

describe("the edge's parameters and Caddyfile (install.env, 2026-12-12-09)", () => {
  const params = (install: string) => readFileSync(join(install, "install.env"), "utf8");
  const caddyfile = (install: string) => readFileSync(join(install, "Caddyfile"), "utf8");

  it("writes install.env for root alone and the Caddyfile from the repository's template, with the edge's defaults", () => {
    const result = run([...INSTALL]);
    expect(result.status, result.all).toBe(0);
    expect(params(result.install)).toBe(`DOMAIN=bots.example.com\nACME_EMAIL=ops@example.com\nEDGE_AUTH_RATE_EVENTS=30\nEDGE_AUTH_RATE_WINDOW=1m\nEDGE_PAGE_RATE_EVENTS=1200\nEDGE_PAGE_RATE_WINDOW=1m\nAGE_RECIPIENT=${AGE}\n`);
    expect(statSync(join(result.install, "install.env")).mode & 0o777).toBe(0o600);
    for (const path of ["deploy/lib/caddyfile.sh", "deploy/caddy/Caddyfile.template"]) {
      expect(result.calls.some((call) => call.startsWith("curl ") && call.includes(`${SOURCE}/${path} -o `)), path).toBe(true);
    }
    expect(readFileSync(join(result.install, "lib", "caddyfile.sh"), "utf8")).toBe(readFileSync(join(ROOT, "deploy", "lib", "caddyfile.sh"), "utf8"));
    expect(readFileSync(join(result.install, "Caddyfile.template"), "utf8")).toBe(readFileSync(join(ROOT, "deploy", "caddy", "Caddyfile.template"), "utf8"));
    const written = caddyfile(result.install);
    expect(written).toContain("\temail ops@example.com\n");
    expect(written).toContain("\nbots.example.com {\n");
    expect(written).not.toContain("{$");
    expect(written).not.toContain("remote_ip");
    // Caddy's own image, named until Task 4 signs it, and nothing of the domain in Caddy's environment any more.
    expect(readFileSync(join(result.install, ".env"), "utf8")).toContain(`CADDY_IMAGE=${CADDY_IMAGE}\n`);
    expect(readFileSync(join(result.install, "compose.yaml"), "utf8")).toContain("    image: ${CADDY_IMAGE:?set CADDY_IMAGE in .env to the edge's image}\n");
    expect(readFileSync(join(result.install, "compose.yaml"), "utf8")).not.toMatch(/^ {6}DOMAIN: /m);
    // Caddy runs as its image's user: its two folders are handed to it when they are made.
    for (const flag of ["-u", "-g"]) expect(result.docker).toContain(`docker run --rm --network none --entrypoint id ${CADDY_IMAGE} ${flag}`);
  });

  it("keeps what the person wrote in install.env, takes a new list of addresses, and restarts Caddy only when its file changed", () => {
    const first = run([...INSTALL, "--allowed-ips", "203.0.113.7 198.51.100.0/24"]);
    expect(first.status, first.all).toBe(0);
    expect(params(first.install)).toContain('ALLOWED_IPS="203.0.113.7 198.51.100.0/24"\n');
    expect(caddyfile(first.install)).toContain("@blocked not remote_ip 203.0.113.7 198.51.100.0/24\n");
    writeFileSync(join(first.install, "install.env"), params(first.install).replace("EDGE_AUTH_RATE_EVENTS=30", "EDGE_AUTH_RATE_EVENTS=50"));
    const again = run([], {}, { dir: first.dir });
    expect(again.status, again.all).toBe(0);
    expect(params(first.install)).toContain("EDGE_AUTH_RATE_EVENTS=50\n");
    expect(params(first.install)).toContain("ACME_EMAIL=ops@example.com\n");
    expect(caddyfile(first.install)).toContain("\t\t\t\tevents 50\n");
    expect(again.docker).toContain("docker compose restart caddy");
    const same = run([], {}, { dir: first.dir });
    expect(same.docker).not.toContain("docker compose restart caddy");
    const open = run(["--allowed-ips", ""], {}, { dir: first.dir });
    expect(open.status, open.all).toBe(0);
    expect(params(first.install)).not.toContain("ALLOWED_IPS");
    expect(caddyfile(first.install)).not.toContain("remote_ip");
  });

  it("needs the ACME e-mail on the first install, and refuses a parameter the Caddyfile cannot take before starting anything", () => {
    const none = run(["--domain", "bots.example.com"]);
    expect(none.status).toBe(1);
    expect(none.stderr).toContain("Say which e-mail the HTTPS certificates are registered with, like this: ");
    expect(none.stderr).toContain("--acme-email ops@example.com");
    const list = run([...INSTALL, "--allowed-ips", "203.0.113.7,198.51.100.0/24"]);
    expect(list.status).toBe(1);
    expect(list.stderr).toContain("ALLOWED_IPS in install.env is not a list of addresses like 203.0.113.7 198.51.100.0/24.");
    expect(list.docker).not.toContain("docker compose up -d --remove-orphans");
    expect(existsSync(join(list.install, "Caddyfile"))).toBe(false);
  });

  it("takes the edge's image from the same release as the server's, by the digest verified", () => {
    const result = run([...INSTALL]);
    expect(result.status, result.all).toBe(0);
    const verified = result.calls.filter((call) => call.startsWith("cosign verify"));
    expect(verified.map((call) => call.split(" ").at(-1))).toEqual([`ghcr.io/xxxphenomxxx/dmzbot:v${VERSION}`, `ghcr.io/xxxphenomxxx/dmzbot-caddy:v${VERSION}`]);
  });
});

describe.skipIf(!posix)("the images' signatures and the GHCR credential (2026-12-12-09, Task 5)", () => {
  const sawSecret = (result: ReturnType<typeof run>) => [result.all, ...result.calls].some((text) => text.includes(GHCR_SECRET));

  it("keeps the token for root alone, signs Docker in with it on standard input, and the value is in no argument and no output", () => {
    const result = run([...INSTALL]);
    expect(result.status, result.all).toBe(0);
    const kept = join(result.dir, "sysroot", "etc", "dmzbot", "ghcr-token");
    expect(readFileSync(kept, "utf8")).toBe(`${GHCR_SECRET}\n`);
    expect(statSync(kept).mode & 0o777).toBe(0o600);
    expect(readFileSync(join(result.dir, "calls.log.login-stdin"), "utf8").trim()).toBe(GHCR_SECRET);
    // calls.log has the argv of every command the installer ran, and ps would show those: the token is in none.
    expect(sawSecret(result)).toBe(false);
    expect(result.calls).toContain("docker login ghcr.io -u dmzbot --password-stdin");
    for (const file of ["compose.yaml", ".env", "install.env"]) expect(readFileSync(join(result.install, file), "utf8").includes(GHCR_SECRET), file).toBe(false);
  });

  it("logs in, then verifies both images, and only then downloads anything", () => {
    const result = run([...INSTALL]);
    const at = (start: string) => result.calls.findIndex((call) => call.startsWith(start));
    const login = at("docker login");
    const dmz = at("cosign verify");
    const caddy = result.calls.findIndex((call, index) => index > dmz && call.startsWith("cosign verify"));
    const pull = at("docker compose pull");
    expect([login, dmz, caddy, pull].every((index) => index >= 0)).toBe(true);
    expect(login).toBeLessThan(dmz);
    expect(dmz).toBeLessThan(caddy);
    expect(caddy).toBeLessThan(pull);
    for (const image of [`ghcr.io/xxxphenomxxx/dmzbot:v${VERSION}`, `ghcr.io/xxxphenomxxx/dmzbot-caddy:v${VERSION}`]) {
      expect(result.calls).toContain(`cosign verify --certificate-identity ${IDENTITY} --certificate-oidc-issuer ${ISSUER} ${image}`);
    }
    // Compose is given the digests that were verified, never the tags.
    expect(readFileSync(join(result.install, ".env"), "utf8")).toContain(`DMZ_IMAGE=${IMAGE}\nCADDY_IMAGE=${CADDY_IMAGE}\n`);
    expect(readFileSync(join(result.install, ".env"), "utf8")).not.toMatch(/IMAGE=[^\n]*:v\d/);
  });

  it("installs cosign at the approved version, from sigstore's release, and keeps it only when its checksum is the approved one", () => {
    const result = run([...INSTALL]);
    const bin = join(result.install, "bin", "cosign");
    expect(readFileSync(bin, "utf8")).toBe(FAKE_COSIGN);
    expect(statSync(bin).mode & 0o777).toBe(0o755);
    expect(result.calls.some((call) => call.startsWith("curl ") && call.includes("https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign-linux-amd64 -o "))).toBe(true);
    const tampered = run([...INSTALL], { env: { FAKE_COSIGN_TAMPERED: "1" } });
    expect(tampered.status).toBe(1);
    expect(tampered.all).toContain("has the wrong checksum, so it was not installed");
    expect(existsSync(join(tampered.install, "bin", "cosign"))).toBe(false);
    expect(tampered.docker).not.toContain("docker compose pull -q");
    const offline = run([...INSTALL], { env: { FAKE_COSIGN_DOWNLOAD_FAILS: "1" } });
    expect(offline.status).toBe(1);
    expect(offline.all).toContain("could not be downloaded");
    expect(offline.docker).not.toContain("docker compose pull -q");
  });

  it("refuses an image whose signature does not check, starts nothing, and writes no setting that names it", () => {
    const refused = run([...INSTALL], { env: { FAKE_COSIGN_FAIL: "none of the expected identities matched" } });
    expect(refused.status).toBe(1);
    expect(refused.all).toContain("no matching signatures: none of the expected identities matched");
    expect(refused.all).toContain(`is not signed by this repository's docker.yml at v${VERSION}, so it is not used.`);
    expect(refused.docker.filter((call) => /^docker (compose (pull|up)|run|image inspect)/.test(call))).toEqual([]);
    expect(existsSync(join(refused.install, ".env"))).toBe(false);
    expect(existsSync(join(refused.install, "compose.yaml"))).toBe(false);
    // Nothing is tried instead: no other tag, no unsigned digest, no switch.
    expect(refused.calls.filter((call) => call.startsWith("cosign verify"))).toHaveLength(1);
    expect(script).not.toMatch(/DMZ_INSTALL_(?:IMAGE|CADDY_IMAGE|NO_VERIFY|SKIP_VERIFY)/);
  });

  it("stops when ghcr.io does not take the token, before verifying or downloading, without the token in what it says", () => {
    const refused = run([...INSTALL], { env: { FAKE_LOGIN: "1" } });
    expect(refused.status).toBe(1);
    expect(refused.all).toContain("ghcr.io did not accept the token");
    expect(refused.calls.some((call) => call.startsWith("cosign "))).toBe(false);
    expect(refused.docker).not.toContain("docker compose pull -q");
    expect(sawSecret(refused)).toBe(false);
  });

  it("needs a token the first time, keeps it for the runs after, and refuses one others can read, one that is empty or not a token", () => {
    const none = run(["--check", "--domain", "bots.example.com", "--version", VERSION], { bare: true });
    expect(none.fixes).toEqual([`Give the token to read DmzBot's images from ghcr.io (a classic token with read:packages) in a file of root's alone: --ghcr-token-file FILE.`]);
    const first = run([...INSTALL]);
    expect(first.status, first.all).toBe(0);
    // The first run kept it (above); the made-up server of a later run is given the same file, as the real one still has it.
    const later = run(["--version", "0.1.152"], { bare: true, files: { "etc/dmzbot/ghcr-token": `${GHCR_SECRET}\n` } }, { dir: first.dir });
    expect(later.status, later.all).toBe(0);
    expect(later.calls).toContain("docker login ghcr.io -u dmzbot --password-stdin");
    const open = mkdtempSync(join(tmpdir(), "dmz-token-"));
    dirs.push(open);
    const readable = join(open, "token");
    writeFileSync(readable, `${GHCR_SECRET}\n`, { mode: 0o644 });
    chmodSync(readable, 0o644);
    const loose = run(["--check", "--domain", "bots.example.com", "--ghcr-token-file", readable]);
    expect(loose.status).toBe(1);
    expect(loose.stderr).toContain("can be read by others on this server");
    expect(sawSecret(loose)).toBe(false);
    for (const bad of ["", "ghp_one\nghp_two\n", "ghp_x y\n", "ghp_$(id)\n"]) {
      writeFileSync(readable, bad, { mode: 0o600 });
      chmodSync(readable, 0o600);
      const refused = run([...INSTALL, "--ghcr-token-file", readable]);
      expect(refused.status, JSON.stringify(bad)).toBe(1);
      expect(refused.docker).not.toContain("docker compose pull -q");
      expect(existsSync(join(refused.dir, "sysroot", "etc", "dmzbot", "ghcr-token"))).toBe(false);
    }
  });

  it("takes only a release's version: no tag, no latest, no branch, no image name", () => {
    for (const version of ["latest", "0.1", "0.1.151; id", "main", "ghcr.io/xxxphenomxxx/dmzbot:v0.1.151"]) {
      const refused = run(["--check", "--domain", "bots.example.com", "--version", version]);
      expect(refused.status, version).toBe(1);
      expect(refused.stderr, version).toContain("is not a released version");
      expect(refused.calls, version).toEqual([]);
    }
  });
});

describe("the mail server for sign-in codes (2026-12-12-09, Task 6, M1)", () => {
  /** The mail server's URL, with its password, in a file of root's alone: never an argument, which shows in ps. */
  const urlFile = (text: string, mode = 0o600) => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-smtp-url-"));
    dirs.push(dir);
    writeFileSync(join(dir, "smtp-url"), text, { mode });
    chmodSync(join(dir, "smtp-url"), mode);
    return join(dir, "smtp-url");
  };
  // A $ that .env must not expand, and an @ in the user name, URL-encoded.
  const URL_WITH_PASSWORD = "smtps://codes%40example.com:pa$$w0rd@smtp.example.com:465";
  const env = (result: { install: string }) => readFileSync(join(result.install, ".env"), "utf8");

  it("writes the URL from its file and the sender to .env, where the server reads them, and shows the URL nowhere", () => {
    const result = run([...INSTALL, "--smtp-url-file", urlFile(`${URL_WITH_PASSWORD}\n`), "--smtp-from", "codes@example.com"]);
    expect(result.status, result.all).toBe(0);
    // In single quotes: Compose reads such a value as it is, without expanding the $ of the password.
    expect(env(result)).toContain(`\nDMZ_SIGNIN_SMTP_URL='${URL_WITH_PASSWORD}'\n`);
    expect(env(result)).toContain("\nDMZ_SIGNIN_SMTP_FROM=codes@example.com\n");
    expect(statSync(join(result.install, ".env")).mode & 0o777).toBe(0o600);
    expect(readFileSync(join(result.install, "install.env"), "utf8")).not.toContain("pa$$w0rd");
    expect(result.all).not.toContain("pa$$w0rd");
    expect(result.calls.join("\n")).not.toContain("pa$$w0rd");
    expect(result.stdout).toContain("Sign-in codes are sent through the mail server in .env.");
    expect(result.stdout).not.toContain("/configurar");

    const again = run(["--domain", "bots.example.com"], {}, { dir: result.dir });
    expect(again.status, again.all).toBe(0);
    expect(env(again)).toContain(`\nDMZ_SIGNIN_SMTP_URL='${URL_WITH_PASSWORD}'\n`);
    expect(env(again)).toContain("\nDMZ_SIGNIN_SMTP_FROM=codes@example.com\n");
  });

  it("without one, leaves the mail server to the owner, in the first-run page", () => {
    const result = run([...INSTALL]);
    expect(result.status, result.all).toBe(0);
    expect(env(result)).not.toContain("DMZ_SIGNIN_SMTP");
    expect(result.stdout).toContain("No mail server was given for the sign-in codes: the owner sets one at https://bots.example.com/configurar.");
  });

  it("refuses, before anything runs and without a word of what the file says, a URL it cannot keep", () => {
    const open = urlFile(URL_WITH_PASSWORD, 0o644);
    for (const [args, why] of [
      [["--smtp-url-file", open, "--smtp-from", "codes@example.com"], `${open} can be read by others on this server, and the mail server's URL holds its password. Run: chmod 600 ${open}  and then run this again.`],
      [["--smtp-url-file", "/nonexistent/smtp-url", "--smtp-from", "codes@example.com"], "/nonexistent/smtp-url is not a file."],
      [["--smtp-url-file", urlFile(""), "--smtp-from", "codes@example.com"], "is empty: write the mail server's URL in it"],
      [["--smtp-url-file", urlFile("https://pa$$w0rd@smtp.example.com"), "--smtp-from", "codes@example.com"], "must start with smtps:// or smtp://, like smtps://user:PASSWORD@smtp.example.com:465"],
      [["--smtp-url-file", urlFile(`${URL_WITH_PASSWORD}\nsmtps://pa$$w0rd@other.example.com`), "--smtp-from", "codes@example.com"], "must be one line, with no spaces"],
      [["--smtp-url-file", urlFile("smtps://codes:pa$$ w0rd@smtp.example.com"), "--smtp-from", "codes@example.com"], "must be one line, with no spaces"],
      [["--smtp-url-file", urlFile("smtps://codes:pa'$$w0rd@smtp.example.com"), "--smtp-from", "codes@example.com"], "Write a ' in it as %27 and a \\ as %5C"],
      [["--smtp-url-file", urlFile("smtps://codes:pa\\$$w0rd@smtp.example.com"), "--smtp-from", "codes@example.com"], "Write a ' in it as %27 and a \\ as %5C"],
      [["--smtp-url-file", urlFile(URL_WITH_PASSWORD)], "--smtp-url-file and --smtp-from go together"],
      [["--smtp-from", "codes@example.com"], "--smtp-url-file and --smtp-from go together"],
      [["--smtp-url-file", urlFile(URL_WITH_PASSWORD), "--smtp-from", "codes at example.com"], "codes at example.com is not an e-mail address"],
      [["--smtp-url", URL_WITH_PASSWORD], "Unknown option --smtp-url"],
    ]) {
      const result = run([...INSTALL, ...args]);
      expect(result.status, args.join(" ")).toBe(1);
      expect(result.stderr, args.join(" ")).toContain(why);
      expect(result.calls, args.join(" ")).toEqual([]);
      if (!args.includes("--smtp-url")) expect(result.all, args.join(" ")).not.toContain("pa$$");
    }
  });
});

describe("the first owner (2026-12-12-09, Task 6, E2)", () => {
  it("needs --owner-email on the first install, before anything runs, and not on a later run", () => {
    const first = run(["--domain", "bots.example.com", "--acme-email", "ops@example.com", "--age-recipient", AGE]);
    expect(first.status).toBe(1);
    expect(first.stderr).toContain("Say who the server's first owner is, by the e-mail they will sign in with, like this:");
    expect(first.docker).toEqual([]);
    const installed = run([...INSTALL]);
    const again = run([], {}, { dir: installed.dir });
    expect(again.status, again.all).toBe(0);
    expect(again.docker.some((call) => call.includes("owner create"))).toBe(false);
    expect(again.stdout).toContain(`To get back in as the owner: cd ${again.install} && sudo docker compose exec dmz dmzbot owner recover`);
  });

  it.runIf(process.platform === "linux")("in a terminal, makes the owner's one-hour link with owner create and shows it there alone", () => {
    const result = run([...INSTALL], { terminal: true });
    expect(result.status, result.stdout).toBe(0);
    expect(result.docker).toContain(`docker compose exec -T dmz dmzbot owner create --email ${OWNER}`);
    // After the server is up and HTTPS answers: the link opens the page Caddy serves.
    expect(result.calls.findIndex((call) => call.includes("owner create"))).toBeGreaterThan(result.calls.findIndex((call) => call.includes("--resolve")));
    expect(result.stdout).toContain(`The first owner, ${OWNER}, signs in with this link. It works once, for one hour, and is shown only here:\n  ${OWNER_LINK}\n`);
    expect(result.stdout.split(OWNER_LINK)).toHaveLength(2);
    // Nothing the installer writes holds it.
    for (const file of [".env", "install.env", "compose.yaml", "Caddyfile"]) expect(readFileSync(join(result.install, file), "utf8"), file).not.toContain("0wner-link");
  });

  it.runIf(process.platform === "linux")("says how to get back in when the server already has an owner, and stops when the link cannot be made", () => {
    const owned = run([...INSTALL], { terminal: true, env: { FAKE_OWNER: "exists" } });
    expect(owned.status, owned.stdout).toBe(0);
    expect(owned.stdout).toContain(`This server already has an owner. To get back in as the owner: cd ${owned.install} && sudo docker compose exec dmz dmzbot owner recover`);
    const broken = run([...INSTALL], { terminal: true, env: { FAKE_OWNER: "broken" } });
    expect(broken.status).toBe(1);
    expect(broken.stdout).toContain(`DmzBot is running, but the first owner's link could not be made (There is no identity database here.). Make it with: cd ${broken.install} && sudo docker compose exec dmz dmzbot owner create --email ${OWNER}`);
  });

  it("has no other way in: no pair, no --email, no access add, no list in .env", () => {
    for (const gone of ["dmzbot pair", "/pair", "access add", "DMZ_SIGNIN_EMAILS", "--email)", "First admin"]) expect(script, gone).not.toContain(gone);
  });
});

describe("the host's daily backup (2026-12-12-09, Task 7)", () => {
  const unit = (result: { dir: string }, name: string) => join(result.dir, "sysroot", "etc", "systemd", "system", name);
  /** What deploy/backup.sh itself reads from install.env: its own param(), run on the file the installer wrote. */
  const backupReads = (install: string, key: string) => spawnSync("bash", ["-c", `PARAMS="$1"; eval "$(sed -n '/^param() {/,/^}/p' "$2")"; param "$3"`, "x",
    join(install, "install.env"), join(ROOT, "deploy", "backup.sh"), key], { encoding: "utf8" }).stdout;

  it("places backup.sh and restore.sh from the same source, and has systemd run the backup as root every day", () => {
    const result = run([...INSTALL]);
    expect(result.status, result.all).toBe(0);
    for (const file of ["backup.sh", "restore.sh"]) {
      expect(readFileSync(join(result.install, file), "utf8"), file).toBe("the repository file\n");
      expect(statSync(join(result.install, file)).mode & 0o777, file).toBe(0o755);
      expect(result.calls.some((call) => call.startsWith(`curl -fsSL --max-time 60 ${SOURCE}/deploy/${file} -o `)), file).toBe(true);
    }
    const service = readFileSync(unit(result, "dmzbot-backup.service"), "utf8");
    expect(service).toContain(`ExecStart=${result.install}/backup.sh --dir ${result.install}`);
    expect(service).toContain("Type=oneshot");
    expect(service).not.toMatch(/^User=/m);
    const timer = readFileSync(unit(result, "dmzbot-backup.timer"), "utf8");
    expect(timer).toContain("OnCalendar=daily");
    expect(timer).toContain("Persistent=true");
    expect(timer).toContain("WantedBy=timers.target");
    expect(result.calls).toContain("systemctl enable --now dmzbot-backup.timer");
    expect(result.calls.indexOf("systemctl enable --now dmzbot-backup.timer")).toBeLessThan(result.calls.indexOf("docker compose up -d --remove-orphans"));
    expect(result.stdout).toContain("The data is backed up every day, encrypted, to /var/backups/dmzbot");
  });

  it("places health.sh and has systemd run it every minute, as root on the host (2026-12-27-72)", () => {
    const result = run([...INSTALL]);
    expect(result.status, result.all).toBe(0);
    expect(statSync(join(result.install, "health.sh")).mode & 0o777).toBe(0o755);
    expect(result.calls.some((call) => call.startsWith(`curl -fsSL --max-time 60 ${SOURCE}/deploy/health.sh -o `))).toBe(true);
    const service = readFileSync(unit(result, "dmzbot-health.service"), "utf8");
    expect(service).toContain(`ExecStart=${result.install}/health.sh --dir ${result.install}`);
    expect(service).toContain("Type=oneshot");
    expect(service).not.toMatch(/^User=/m);
    // What the script and Docker print is kept (a failed restart says why); systemd's lines for each run, at info, are not.
    expect(service).toContain("SyslogLevel=notice\nLogLevelMax=notice");
    const timer = readFileSync(unit(result, "dmzbot-health.timer"), "utf8");
    expect(timer).toContain("OnUnitActiveSec=1min");
    // systemd's own default lets each run come up to a minute late.
    expect(timer).toContain("AccuracySec=5s");
    expect(timer).toContain("WantedBy=timers.target");
    expect(result.calls).toContain("systemctl enable --now dmzbot-health.timer");
    const off = run(["--uninstall"], {}, { dir: result.dir });
    expect(off.calls).toContain("systemctl disable --now dmzbot-health.timer");
  });

  /** The copy command in a file of root's alone (0600): a command may hold a credential, and an argument shows in ps. */
  const commandFile = (text: string, mode = 0o600) => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-copy-command-"));
    dirs.push(dir);
    writeFileSync(join(dir, "copy-command"), text, { mode });
    chmodSync(join(dir, "copy-command"), mode);
    return join(dir, "copy-command");
  };

  // #10's NC (2026-12-15 22:30): backup.sh ran the command with sh -c, which put it, a credential included, in ps every
  // day. It is kept instead as root's own script beside backup.sh, which runs it by its path; install.env names the path.
  it("keeps the copy command as root's own script beside backup.sh, byte for byte, and only its path in install.env", () => {
    // Two lines, both kinds of quote and a backslash: nothing is read back out of install.env, so all of it is kept.
    const copy = String.raw`set -e
rclone copyto --config /root/rclone.conf "$1" 'remote:dmzbot\backups'
`;
    const result = run([...INSTALL, "--backup-copy-command-file", commandFile(copy)]);
    expect(result.status, result.all).toBe(0);
    const script = join(result.install, "backup-copy.sh");
    expect(readFileSync(script, "utf8")).toBe(copy);
    expect(statSync(script).mode & 0o777).toBe(0o700);
    expect(statSync(join(result.install, "install.env")).mode & 0o777).toBe(0o600);
    expect(backupReads(result.install, "AGE_RECIPIENT")).toBe(AGE);
    expect(backupReads(result.install, "BACKUP_COPY_SCRIPT")).toBe(script);
    expect(readFileSync(join(result.install, "install.env"), "utf8")).not.toContain("rclone");
    // Never in the output nor in an argument: a copy command may name where the backups go, or hold a credential.
    expect(result.all).not.toContain("rclone");
    expect(result.calls.join("\n")).not.toContain("rclone");

    const again = run(["--domain", "bots.example.com"], {}, { dir: result.dir });
    expect(again.status, again.all).toBe(0);
    expect(backupReads(result.install, "AGE_RECIPIENT")).toBe(AGE);
    expect(backupReads(result.install, "BACKUP_COPY_SCRIPT")).toBe(script);
    expect(readFileSync(script, "utf8")).toBe(copy);

    const cleared = run(["--backup-copy-command-file", ""], {}, { dir: result.dir });
    expect(cleared.status, cleared.all).toBe(0);
    expect(readFileSync(join(result.install, "install.env"), "utf8")).not.toContain("BACKUP_COPY");
    expect(existsSync(script)).toBe(false);
  });

  it("reads the copy command only from a file others cannot read, and no longer takes it as an argument", () => {
    const open = commandFile("rclone copyto \"$0\" remote:x", 0o644);
    const refused = run([...INSTALL, "--backup-copy-command-file", open]);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain(`${open} can be read by others on this server, and a copy command may hold a credential. Run: chmod 600 ${open}  and then run this again.`);
    expect(refused.all).not.toContain("rclone");
    expect(refused.calls).toEqual([]);
    for (const [args, why] of [
      [["--backup-copy-command-file", "/nonexistent/copy-command"], "/nonexistent/copy-command is not a file."],
      [["--backup-copy-command-file", commandFile("")], "is empty: write the copy command in it"],
      [["--backup-copy-command", "rclone copyto \"$0\" remote:x"], "Unknown option --backup-copy-command"],
    ] as const) {
      const result = run([...INSTALL, ...args]);
      expect(result.status, args.join(" ")).toBe(1);
      expect(result.stderr, args.join(" ")).toContain(why);
      expect(result.calls, args.join(" ")).toEqual([]);
    }
  });

  it("installs age when it is missing, and stops before starting anything when it cannot", () => {
    const present = run([...INSTALL]);
    expect(present.calls.some((call) => call.startsWith("apt-get"))).toBe(false);
    const missing = run([...INSTALL], { without: ["age"] });
    expect(missing.status, missing.all).toBe(0);
    expect(missing.calls).toContain("apt-get install -y age");
    const refused = run([...INSTALL], { without: ["age"], env: { FAKE_APT: "100" } });
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("age, which encrypts the daily backup, could not be installed (apt-get's message is above). Run: sudo apt-get install -y age  and then run this again.");
    expect(refused.docker).not.toContain("docker compose up -d --remove-orphans");
  });

  it("needs the backup's age public key on the first install, and refuses one that is not, before anything else", () => {
    const first = run(["--domain", "bots.example.com", "--acme-email", "ops@example.com"]);
    expect(first.status).toBe(1);
    expect(first.stderr).toContain("Say which age public key the daily backup is encrypted to (age-keygen prints it; keep the private key off this server), like this:");
    expect(first.docker).toEqual([]);
    for (const [args, why] of [
      // A private key given by mistake is never written back, not even in the refusal.
      [["--age-recipient", "AGE-SECRET-KEY-1QQQ"], "That is an age private key, which must never be on this server. Give the public key age-keygen printed beside it (age1…), and keep the private key elsewhere."],
      [["--age-recipient", `${AGE} x`], `${AGE} x is not an age public key: give the one age-keygen prints as "Public key: age1…".`],
    ]) {
      const refused = run([...INSTALL, ...args]);
      expect(refused.status, args.join(" ")).toBe(1);
      expect(refused.stderr, args.join(" ")).toContain(why);
      expect(refused.all).not.toContain("AGE-SECRET-KEY-1QQQ");
      expect(refused.calls.filter((call) => !call.startsWith("id ")), args.join(" ")).toEqual([]);
    }
  });

  it("--uninstall turns the daily backup off and keeps the backups made", () => {
    const installed = run([...INSTALL]);
    const result = run(["--uninstall"], {}, { dir: installed.dir });
    expect(result.status, result.all).toBe(0);
    expect(result.calls).toContain("systemctl disable --now dmzbot-backup.timer");
    expect(result.stdout).toContain("The daily backup is off; the backups made are kept in /var/backups/dmzbot.");
  });
});

describe("the record of the operator's access (2026-12-12-09, Q64)", () => {
  const sysfile = (result: { dir: string }, path: string) => readFileSync(join(result.dir, "sysroot", path), "utf8");

  it("has auditd record every docker command run on this server, with its arguments, before the server starts", () => {
    const result = run([...INSTALL]);
    expect(result.status, result.all).toBe(0);
    const rules = sysfile(result, "etc/audit/rules.d/dmzbot.rules");
    // The docker client itself, where its link leads: docker exec and docker compose exec are each a run of it.
    expect(rules).toContain(`-w ${realpathSync(join(result.dir, "bin", "docker"))} -p x -k dmzbot-docker`);
    expect(result.calls).toContain("augenrules --load");
    expect(result.calls).toContain("systemctl enable --now auditd");
    expect(result.calls.indexOf("augenrules --load")).toBeLessThan(result.calls.indexOf("docker compose up -d --remove-orphans"));
    expect(result.stdout).toContain("Each SSH sign-in is kept in the journal for 180 days (journalctl -u ssh), and auditd records every docker command run on this server (sudo ausearch -if /var/log/audit/audit.log -k dmzbot-docker -i).");
  });

  // systemd-journald switches the kernel's audit off whenever it stops (audit_enabled=0, seen in the e2e on 22.04 and 24.04): a
  // journal restarted after auditd was loaded left docker commands unrecorded, on a real server as well.
  it("restarts the journal before it loads auditd's rules, and has the journal turn audit back on whenever it starts", () => {
    const result = run([...INSTALL]);
    expect(result.status, result.all).toBe(0);
    const at = (call: string) => result.calls.indexOf(call);
    expect(at("systemctl restart systemd-journald")).toBeGreaterThan(-1);
    expect(at("systemctl restart systemd-journald")).toBeLessThan(at("systemctl enable --now auditd"));
    expect(at("systemctl restart systemd-journald")).toBeLessThan(at("augenrules --load"));
    const dropIn = sysfile(result, "etc/systemd/system/systemd-journald.service.d/dmzbot-audit.conf");
    expect(dropIn).toContain("[Service]\nExecStartPost=-/usr/sbin/auditctl -e 1\n");
    expect(at("systemctl daemon-reload")).toBeLessThan(at("systemctl restart systemd-journald"));
  });

  it("keeps the journal, which holds sshd's log, on disk for 180 days and at most 1 GB", () => {
    const result = run([...INSTALL]);
    const journald = sysfile(result, "etc/systemd/journald.conf.d/dmzbot.conf");
    expect(journald).toContain("[Journal]\nStorage=persistent\nMaxRetentionSec=180day\nSystemMaxUse=1G\n");
    expect(result.calls).toContain("systemctl restart systemd-journald");
  });

  it("installs auditd when it is missing, and stops before starting anything when it cannot", () => {
    const missing = run([...INSTALL], { without: ["augenrules"] });
    expect(missing.status, missing.all).toBe(0);
    expect(missing.calls).toContain("apt-get install -y auditd");
    const refused = run([...INSTALL], { without: ["augenrules"], env: { FAKE_APT: "100" } });
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("auditd, which records the docker commands run here, could not be installed (apt-get's message is above). Run: sudo apt-get install -y auditd  and then run this again.");
    expect(refused.docker).not.toContain("docker compose up -d --remove-orphans");
  });
});

describe("the installer's limits", () => {
  it("sizes the server's memory and CPU by this server's, and keeps a value already set", () => {
    const sized = run([...INSTALL], { memoryKb: 16_000_000, env: { FAKE_CPUS: "8" } });
    expect(sized.status).toBe(0);
    const env = readFileSync(join(sized.install, ".env"), "utf8");
    // A gigabyte stays with the system and Caddy: 15625 MB of memory gives the server 14601 MB.
    expect(env).toContain("DMZ_MEM_LIMIT=14601m\n");
    expect(env).toContain("DMZ_CPUS=8\n");
    const env2 = env.replace("DMZ_MEM_LIMIT=14601m", "DMZ_MEM_LIMIT=6g");
    writeFileSync(join(sized.install, ".env"), env2);
    const again = run([], { env: { FAKE_CPUS: "2" } }, { dir: sized.dir });
    expect(again.status).toBe(0);
    expect(readFileSync(join(sized.install, ".env"), "utf8")).toContain("DMZ_MEM_LIMIT=6g\n");
    expect(readFileSync(join(sized.install, ".env"), "utf8")).toContain("DMZ_CPUS=8\n");
  });
});

describe("the installer's e2e", () => {
  it("is held to the installer's contract in scripts/testing/deploy-e2e.test.ts, and never installs an image of its own naming", () => {
    const e2e = readFileSync(join(ROOT, "deploy", "e2e", "run.sh"), "utf8");
    expect(e2e).not.toContain("DMZ_INSTALL_IMAGE");
    expect(e2e).not.toContain("OLD_IMAGE");
    expect(script).not.toContain("DMZ_INSTALL_IMAGE");
  });
});
