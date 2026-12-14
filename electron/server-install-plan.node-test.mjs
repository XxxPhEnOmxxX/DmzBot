import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SETUP_DEFAULTS } from "../shared/server-setup.ts";
import {
  compareVersions, DEFAULT_INSTALL_FOLDER, DEFAULT_REMOTE_PORT, installKey, installScript, NODE_PIN, nodePlatform, offeredHost, parseFacts, parseLine, parseSshG, preflightScript, preflightVerdict, redact, serviceLayout,
  shellQuote, sshConfigHosts, sshConfigIncludes, sshProblem, sshTarget, startScript, uninstallScript, userLaunchdPlist, userSystemdUnit, validFolder,
} from "./server-install-plan.mjs";

test("ssh config: Host names only, without patterns, comments or duplicates", () => {
  const text = [
    "# my machines",
    "Host mini mini.local",
    "  HostName 192.168.1.20",
    "Host *",
    "  ServerAliveInterval 30",
    "host=vps   # rented",
    "Host !bad *.corp gh?",
    "Match host foo",
    "Host mini \"quoted\"",
    "Host -oProxyCommand=evil",
  ].join("\n");
  assert.deepEqual(sshConfigHosts(text), ["mini", "mini.local", "vps", "quoted"]);
  assert.deepEqual(sshConfigIncludes("Include config.d/*\n  include ~/.ssh/extra /etc/ssh/more # x", "/h/.ssh"), ["/h/.ssh/config.d/*", "~/.ssh/extra", "/etc/ssh/more"]);
});

test("ssh -G: where a Host goes, and git hosts left out", () => {
  const resolved = parseSshG("user maus\nhostname 10.0.0.5\nport 2222\nidentityfile ~/.ssh/id_ed25519\n");
  assert.deepEqual(resolved, { hostname: "10.0.0.5", user: "maus", port: 2222 });
  assert.equal(offeredHost(resolved), true);
  assert.equal(offeredHost(parseSshG("hostname github.com\nport 22\n")), false);
  assert.equal(offeredHost(parseSshG("hostname ssh.github.com\n")), false);
  assert.equal(offeredHost(parseSshG("hostname notgithub.com\n")), true);
});

test("a target is a Host name or user@host, never something ssh reads as an option or a shell reads as code", () => {
  assert.deepEqual(sshTarget(" maus@192.168.1.20 "), { ok: true, target: "maus@192.168.1.20", host: "192.168.1.20" });
  assert.deepEqual(sshTarget("mini"), { ok: true, target: "mini", host: "mini" });
  assert.equal(sshTarget("root@fe80::1").ok, true);
  for (const bad of ["", "-oProxyCommand=touch /tmp/x", "a b", "me@$(id)", "host;rm", "me@-p", "@host", "me@", "x".repeat(200), "me@host:22", "`id`"]) {
    assert.equal(sshTarget(bad).ok, false, bad);
  }
  assert.equal(validFolder(".dmzbot-server"), true);
  assert.equal(validFolder("apps/maus"), true);
  for (const bad of ["../x", "/abs", "a/../b", "a b", "$HOME", "a;b", "", "./a"]) assert.equal(validFolder(bad), false, bad);
});

const posix = { skip: process.platform === "win32" ? "needs a POSIX sh" : false };

test("shellQuote survives a real shell", posix, () => {
  for (const value of ["plain", "it's", "$(id) `id` ${HOME}", "a\nb", "'\"'\"'", "\\"]) {
    assert.equal(execFileSync("sh", ["-c", `printf %s ${shellQuote(value)}`], { encoding: "utf8" }), value);
  }
});

test("preflight facts and the verdict", () => {
  const facts = parseFacts("noise\n@@fact os=Linux\n@@fact arch=x86_64\n@@fact home=/home/maus\n@@fact libc=glibc\n@@fact disk_mb=40000\n@@fact fetch=curl\n@@fact sha=sha256sum\n@@fact tar=yes\n@@fact systemd_user=yes\n@@fact linger=no\n@@fact tailscale=yes\n@@done\n");
  assert.equal(nodePlatform(facts), "linux-x64");
  assert.deepEqual(preflightVerdict(facts), { ok: true, keep: "systemd", notes: ["linger", "tailscale"], platform: "linux-x64" });
  const mac = { os: "Darwin", arch: "arm64", home: "/Users/m", disk_mb: "90000", fetch: "curl", sha: "shasum", tar: "yes" };
  assert.deepEqual(preflightVerdict(mac), { ok: true, keep: "launchd", notes: [], platform: "darwin-arm64" });
  const blocker = (patch) => preflightVerdict({ ...facts, ...patch }).blocker;
  assert.equal(blocker({ os: "FreeBSD" }), "os");
  assert.equal(blocker({ os: "MINGW64_NT" }), "os");
  assert.equal(blocker({ arch: "armv7l" }), "arch");
  assert.equal(blocker({ libc: "musl" }), "musl");
  assert.equal(blocker({ disk_mb: "300" }), "disk");
  assert.equal(blocker({ fetch: "none" }), "fetch");
  assert.equal(blocker({ sha: "none" }), "tools");
  assert.equal(blocker({ systemd_user: "no" }), "systemd");
  assert.equal(blocker({ home: "/" }), "home");
  // An update needs less room: Node.js is already there.
  assert.equal(preflightVerdict({ ...facts, disk_mb: "700", installed: "0.1.190" }).ok, true);
});

test("the preflight runs in a plain shell and reads this machine", posix, () => {
  const home = mkdtempSync(join(tmpdir(), "dmz-preflight-"));
  try {
    const out = execFileSync("sh", ["-s"], { input: preflightScript({ port: 64_999 }), env: { HOME: home, PATH: process.env.PATH }, encoding: "utf8" });
    const facts = parseFacts(out);
    assert.equal(facts.home, home);
    assert.equal(facts.installed, "none");
    assert.equal(facts.port, "none");
    assert.ok(Number(facts.disk_mb) > 0);
    assert.match(out, /@@done$/m);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("install and uninstall scripts take only validated values", () => {
  assert.throws(() => installScript({ version: "1.2.3; rm -rf ~", platform: "linux-x64" }), /version/);
  assert.throws(() => installScript({ version: "0.1.193", platform: "linux-armv7" }), /platform/);
  assert.throws(() => installScript({ version: "0.1.193", platform: "linux-x64", folder: "../etc" }), /install folder/);
  assert.throws(() => uninstallScript({ folder: "$(id)" }), /install folder/);
  assert.throws(() => preflightScript({ port: 80 }), /port/);
  const script = installScript({ version: "0.1.193", platform: "darwin-arm64", folder: "maus-srv" });
  assert.match(script, /ROOT="\$HOME"\/'maus-srv'/);
  assert.match(script, /6a9724d9b50a5f22b4816cded441b5a8d9ddae546191a5e5b7efa5a5e2ee26d5/);
  assert.match(uninstallScript({}), /rm -rf "\$ROOT\/app" "\$ROOT\/node"/);
  assert.doesNotMatch(uninstallScript({}), /rm -rf "\$ROOT"\n/);
  assert.match(uninstallScript({ removeData: true }), /rm -rf "\$ROOT"\n/);
});

test("service files quote paths with spaces, quotes, % and $, and refuse line breaks", () => {
  const layout = serviceLayout({ home: "/home/it's 100% $me", port: 8801 });
  const unit = userSystemdUnit(layout);
  assert.match(unit, /^ExecStart="\/home\/it's 100%% \$\$me\/\.dmzbot-server\/node\/24\.22\.0\/bin\/node" .* "serve" "--port" "8801" "--data-dir" /m);
  assert.match(unit, /^Environment="DMZ_DATA_DIR=\/home\/it's 100%% \$\$me\/\.dmzbot-server\/data"$/m);
  assert.match(unit, /^WantedBy=default\.target$/m);
  assert.match(unit, /^Environment="DMZ_INSTALLED_BY=desktop-ssh"$/m, "the server knows this app updates it");
  assert.doesNotMatch(unit, /^User=/m);
  const plist = userLaunchdPlist(serviceLayout({ home: "/Users/a&b <c>", port: 8799 }));
  assert.match(plist, /<string>\/Users\/a&amp;b &lt;c&gt;\/\.dmzbot-server\/data<\/string>/);
  assert.match(plist, /<string>com\.dmzbot\.server<\/string>/);
  assert.throws(() => serviceLayout({ home: "/home/a\nExecStartPre=/bin/evil", port: 8799 }) && userSystemdUnit(serviceLayout({ home: "/home/a\nx", port: 8799 })), /line break/);
});

test("the start script carries the service file in a here-document it can't break out of", () => {
  const layout = serviceLayout({ home: "/home/SERVICE_FILE_END", port: 8799 });
  const script = startScript({ keep: "systemd", layout, port: 8799 });
  assert.match(script, /<<'SERVICE_FILE_END'\n/);
  assert.equal(script.split("\n").filter((line) => line === "SERVICE_FILE_END").length, 1);
  assert.match(script, /fail rolledBack/);
  assert.match(startScript({ keep: "launchd", layout, port: 8799 }), /launchctl bootstrap "gui\/\$U"/);
  assert.throws(() => startScript({ keep: "cron", layout, port: 8799 }), /keep/);
});

test("script output lines, with codes and tokens taken out", () => {
  assert.deepEqual(parseLine("@@step package"), { kind: "step", step: "package" });
  assert.deepEqual(parseLine("@@fact port=8799"), { kind: "fact", key: "port", value: "8799" });
  assert.deepEqual(parseLine("@@done"), { kind: "done" });
  assert.deepEqual(parseLine("@@fail start pairing code ABCD-EFGH-JKLM token dmz_sess_abcdefghijk"), { kind: "fail", code: "start", detail: "pairing code ····-····-···· token dmz_…" });
  assert.equal(parseLine("npm WARN something"), null);
  assert.equal(redact("dmz_pair_0123456789abcdef"), "dmz_…");
});

test("ssh's words for a failed connection", () => {
  assert.equal(sshProblem("maus@10.0.0.5: Permission denied (publickey)."), "auth");
  assert.equal(sshProblem("ssh: Could not resolve hostname nope: nodename nor servname provided"), "resolve");
  assert.equal(sshProblem("ssh: connect to host 10.0.0.5 port 22: Connection refused"), "refused");
  assert.equal(sshProblem("ssh: connect to host 10.0.0.5 port 22: Operation timed out"), "unreachable");
  assert.equal(sshProblem("@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@\nHost key verification failed."), "hostKey");
  assert.equal(sshProblem("kex_exchange_identification: read: Connection reset by peer"), "unreachable");
  assert.equal(sshProblem("something new"), "other");
});

test("the renderer's Advanced defaults are the install's", () => {
  assert.deepEqual(SETUP_DEFAULTS, { folder: DEFAULT_INSTALL_FOLDER, port: DEFAULT_REMOTE_PORT });
});

/** A home with an install folder whose Node.js is this one and whose npm is a trap: every call it gets is written to
 * `npm-calls` in the home, and fails. `version(name)` puts a version in its folder as an install leaves it. */
function fakeInstallHome() {
  const home = mkdtempSync(join(tmpdir(), "dmz-install-"));
  const root = join(home, DEFAULT_INSTALL_FOLDER);
  const bin = join(root, "node", NODE_PIN.version, "bin");
  mkdirSync(join(root, "app"), { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "node"), `#!/bin/sh\nexec ${shellQuote(process.execPath)} "$@"\n`);
  // The install never runs npm: a call is written down and fails.
  writeFileSync(join(bin, "npm"), "#!/bin/sh\nprintf '%s\\n' \"$*\" >>\"$HOME/npm-calls\"\necho 'npm must never run' >&2\nexit 1\n");
  chmodSync(join(bin, "node"), 0o755);
  chmodSync(join(bin, "npm"), 0o755);
  writeFileSync(join(root, "port"), "8799\n");
  const env = { HOME: home, PATH: process.env.PATH };
  const run = (text) => {
    try { return { code: 0, out: execFileSync("sh", ["-s"], { input: text, env, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }) }; } catch (error) { return { code: error.status, out: String(error.stdout) }; }
  };
  const install = (version, options = {}) => run(installScript({ version, platform: "linux-x64", ...options }));
  /** An app folder as an install leaves it. */
  const version = (name) => {
    mkdirSync(join(root, "app", name, "node_modules", "dmzbot", "dist-server"), { recursive: true });
    writeFileSync(join(root, "app", name, "node_modules", "dmzbot", "dist-server", "dmzbot.js"), "x");
  };
  const apps = () => readdirSync(join(root, "app")).sort();
  const link = (name) => { try { return readlinkSync(join(root, name)); } catch { return null; } };
  return { home, root, env, run, install, version, apps, link, done: () => rmSync(home, { recursive: true, force: true }) };
}

test("a version that isn't there is refused before npm runs at all; one that is there starts without downloading", posix, () => {
  const box = fakeInstallHome();
  try {
    const refused = box.install("0.1.193");
    assert.equal(refused.code, 1, refused.out);
    assert.match(refused.out, /^@@fail unpublished \S.*published/m, "the reason is in English, for the setup page to put in its own words");
    assert.equal(existsSync(join(box.home, "npm-calls")), false, "npm never ran, not even a lookup");
    assert.doesNotMatch(refused.out, /@@step (package|node)/);
    assert.deepEqual(box.apps(), [], "nothing was written");
    assert.equal(box.link("current"), null);
    assert.equal(existsSync(join(box.root, ".lock")), false, "the lock goes with the run");
    // The same version, already in its folder (an earlier setup, or a newer app's): started as it is, nothing downloaded.
    box.version("0.1.193");
    const there = box.install("0.1.193");
    assert.equal(there.code, 0, there.out);
    assert.match(there.out, /^@@fact version=0\.1\.193$/m);
    assert.match(there.out, /@@done$/m);
    assert.doesNotMatch(there.out, /@@step package/);
    assert.equal(existsSync(join(box.home, "npm-calls")), false, "npm never ran for a version already there");
    assert.equal(box.link("current"), "app/0.1.193");
  } finally { box.done(); }
});

test("updates keep only the version running and the one before it, and the install's npm cache goes", posix, () => {
  const box = fakeInstallHome();
  const { home, root, install } = box;
  try {
    // Left by an install from before old versions were removed, and folders that aren't strictly a version.
    for (const old of ["0.1.180", "0.1.181", "0.1.182.partial", "notes", "0", "1..2", "1.2", "1.2.3.4"]) mkdirSync(join(root, "app", old), { recursive: true });
    // Each version is already on the machine (the install no longer downloads any): the run switches to it and prunes.
    for (const version of ["0.1.190", "0.1.191", "0.1.192", "0.1.193"]) { box.version(version); assert.match(install(version).out, /@@done$/m); }
    assert.deepEqual(box.apps(), ["0", "0.1.192", "0.1.193", "1..2", "1.2", "1.2.3.4", "notes"]);
    assert.equal(box.link("current"), "app/0.1.193");
    assert.equal(box.link("previous"), "app/0.1.192");
    assert.equal(existsSync(join(root, "npm-cache")), false, "the cache the install used is gone");
    assert.equal(existsSync(join(home, "npm-calls")), false, "npm is never run");
    // Again on the same version: nothing it needs goes.
    install("0.1.193");
    assert.deepEqual(box.apps(), ["0", "0.1.192", "0.1.193", "1..2", "1.2", "1.2.3.4", "notes"]);
    // A version that previous points at stays even when current moved back to it (a rollback).
    rmSync(join(root, "current"));
    symlinkSync("app/0.1.192", join(root, "current"));
    box.version("0.1.194");
    install("0.1.194");
    assert.deepEqual(box.apps().filter((name) => name.startsWith("0.1.")), ["0.1.192", "0.1.194"]);
  } finally { box.done(); }
});

test("removing old versions fails closed: links written another way, copies and links outside are never pruned through", posix, async (t) => {
  const cases = [
    // `current` spelled another way and the new version not there: refused, and the running version stays as it is.
    ["current -> ./app/1.0.0, 2.0.0 not there", (box) => { box.version("1.0.0"); symlinkSync("./app/1.0.0", join(box.root, "current")); }, { code: 1, apps: ["1.0.0"], current: "./app/1.0.0", fail: /@@fail unpublished / }],
    ["current -> app/1.0.0/, 2.0.0 not there", (box) => { box.version("1.0.0"); symlinkSync("app/1.0.0/", join(box.root, "current")); }, { code: 1, apps: ["1.0.0"], current: "app/1.0.0/", fail: /@@fail unpublished / }],
    ["current -> ./app/1.0.0, 2.0.0 there", (box) => { box.version("2.0.0"); box.version("1.0.0"); box.version("0.9.0"); symlinkSync("./app/1.0.0", join(box.root, "current")); }, { code: 0, apps: ["1.0.0", "2.0.0"], current: "app/2.0.0", previous: "app/1.0.0" }],
    // A real folder copied over the link: never written into, nothing pruned, and the run says why.
    ["current is a copied folder", (box) => { box.version("1.0.0"); box.version("0.9.0"); mkdirSync(join(box.root, "current")); }, { code: 1, apps: ["0.9.0", "1.0.0"], fail: /@@fail folder .*current isn't a link/ }],
    ["previous is a copied folder", (box) => { box.version("1.0.0"); box.version("0.9.0"); symlinkSync("app/1.0.0", join(box.root, "current")); mkdirSync(join(box.root, "previous")); }, { code: 1, apps: ["0.9.0", "1.0.0"], fail: /@@fail folder .*previous isn't a link/ }],
    // A link inside app/ that leads elsewhere is never followed into.
    ["app/0.5.0 links outside", (box) => { box.version("2.0.0"); box.version("1.0.0"); symlinkSync("app/1.0.0", join(box.root, "current")); mkdirSync(join(box.home, "outside")); writeFileSync(join(box.home, "outside", "precious"), "x"); symlinkSync(join(box.home, "outside"), join(box.root, "app", "0.5.0")); }, { code: 0, apps: ["0.5.0", "1.0.0", "2.0.0"], current: "app/2.0.0", previous: "app/1.0.0", outside: true }],
    ["previous dangles", (box) => { box.version("2.0.0"); box.version("1.0.0"); box.version("0.8.0"); symlinkSync("app/1.0.0", join(box.root, "current")); symlinkSync("app/0.7.0", join(box.root, "previous")); }, { code: 0, apps: ["1.0.0", "2.0.0"], current: "app/2.0.0", previous: "app/1.0.0" }],
  ];
  for (const [name, arrange, expected] of cases) {
    await t.test(name, () => {
      const box = fakeInstallHome();
      try {
        arrange(box);
        const { code, out } = box.install("2.0.0");
        assert.equal(code, expected.code, out);
        assert.deepEqual(box.apps(), expected.apps);
        if (expected.current) assert.equal(box.link("current"), expected.current);
        if (expected.previous) assert.equal(box.link("previous"), expected.previous);
        if (expected.fail) assert.match(out, expected.fail);
        if (expected.outside) assert.equal(readFileSync(join(box.home, "outside", "precious"), "utf8"), "x");
        assert.equal(existsSync(join(box.root, ".lock")), false, "the lock goes with the run");
      } finally { box.done(); }
    });
  }
});

test("the install writes its own id once and keeps it across updates and repairs; uninstall removes it", posix, () => {
  const box = fakeInstallHome();
  try {
    const id = (out) => /^@@fact install_id=(.*)$/m.exec(out)?.[1];
    box.version("0.1.190");
    const first = id(box.install("0.1.190").out);
    assert.match(first, /^[0-9a-f]{32}$/);
    box.version("0.1.191");
    assert.equal(id(box.install("0.1.191").out), first);
    assert.equal(id(box.install("0.1.191").out), first);
    assert.equal(parseFacts(box.run(preflightScript({ port: 64_999 })).out).install_id, first, "the check reports it too");
    const other = fakeInstallHome();
    try { other.version("0.1.190"); assert.notEqual(id(other.install("0.1.190").out), first, "another install, another id"); } finally { other.done(); }
    box.run(uninstallScript({}));
    assert.equal(existsSync(join(box.root, "install-id")), false);
  } finally { box.done(); }
});

/** A process's start time as the lock records it: /proc's on Linux, else ps's in the C locale and UTC. */
const startOf = (pid) => (existsSync(`/proc/${pid}/stat`)
  ? `proc ${readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\) /s, "").split(" ")[19]}\n`
  : execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C", TZ: "UTC0" } }));
const until = async (check) => { while (!check()) await new Promise((resolve) => setTimeout(resolve, 50)); };
/** An install running in the background, its output read as it comes. */
function background(box, text, env = {}) {
  const child = spawn("sh", ["-s"], { env: { ...box.env, ...env }, cwd: box.home, stdio: ["pipe", "pipe", "pipe"] });
  const run = { child, out: "", done: new Promise((resolve) => child.once("close", (code) => resolve(code))) };
  child.stdout.on("data", (chunk) => { run.out += chunk; });
  child.stdin.end(text);
  return run;
}

test("one setup at a time: a live run's lock is never taken, however long it runs; a dead one's is", posix, async (t) => {
  const plant = (box, { pid, start, ageMinutes = 0 }) => {
    const lock = join(box.root, ".lock");
    mkdirSync(lock);
    if (start !== undefined) writeFileSync(join(lock, "start"), start);
    if (pid !== undefined) writeFileSync(join(lock, "pid"), `${pid}\n`);
    if (ageMinutes) { const then = new Date(Date.now() - ageMinutes * 60_000); utimesSync(lock, then, then); }
  };
  for (const [name, lock, expected] of [
    ["a live pid, its own start time", { pid: process.pid, start: startOf(process.pid) }, "busy"],
    // A download can take an hour: the lock's age never makes a live run's lock stale.
    ["a live pid, two hours old", { pid: process.pid, start: startOf(process.pid), ageMinutes: 120 }, "busy"],
    ["a dead pid", { pid: 999_999, start: "Thu Jan  1 00:00:00 2026\n" }, "taken"],
    ["a pid now naming another process", { pid: process.pid, start: "Thu Jan  1 00:00:00 2026\n", ageMinutes: 1 }, "taken"],
    ["no pid yet, just made", {}, "busy"],
    ["no pid, over 30 minutes old", { ageMinutes: 40 }, "taken"],
    // A ps that can't tell start times (busybox): a recent lock is busy, an old one can't be busy forever.
    ["a live pid, no start time it could read, recent", { pid: process.pid, start: "" }, "busy"],
    ["a live pid, no start time it could read, over 30 minutes old", { pid: process.pid, start: "", ageMinutes: 40 }, "taken"],
  ]) {
    await t.test(name, () => {
      const box = fakeInstallHome();
      try {
        box.version("0.1.190");
        plant(box, lock);
        const { code, out } = box.install("0.1.190", { lockWaitSeconds: 1 });
        if (expected === "busy") {
          assert.match(out, /^@@fail busy /m);
          assert.equal(box.link("current"), null, "nothing touched");
          assert.ok(existsSync(join(box.root, ".lock")), "someone else's lock stays");
        } else {
          assert.equal(code, 0, out);
          assert.equal(existsSync(join(box.root, ".lock")), false, "taken over, then let go");
        }
      } finally { box.done(); }
    });
  }

  await t.test("clients in other locales and time zones (ssh forwards LANG and LC_*) read the same start time", () => {
    const box = fakeInstallHome();
    try {
      box.version("0.1.190");
      plant(box, { pid: process.pid, start: startOf(process.pid) });
      let second;
      try {
        second = execFileSync("sh", ["-s"], { input: installScript({ version: "0.1.190", platform: "linux-x64", lockWaitSeconds: 1 }), env: { ...box.env, LANG: "C", LC_ALL: "C", TZ: "America/Los_Angeles" }, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] });
      } catch (error) { second = String(error.stdout ?? ""); }
      assert.match(second, /^@@fail busy /m, "the live run's lock holds");
      assert.ok(existsSync(join(box.root, ".lock")), "someone else's lock stays");
    } finally { box.done(); }
  });

  await t.test("a run that refuses a version lets go of its lock, and another's lock is never let go", () => {
    const box = fakeInstallHome();
    try {
      assert.match(box.install("0.1.190").out, /^@@fail unpublished /m);
      assert.equal(existsSync(join(box.root, ".lock")), false, "its own lock goes");
      plant(box, { pid: process.pid, start: startOf(process.pid) });
      assert.match(box.install("0.1.190", { lockWaitSeconds: 1 }).out, /^@@fail busy /m, "busy comes before the refusal");
      assert.equal(readFileSync(join(box.root, ".lock", "pid"), "utf8"), `${process.pid}\n`, "another run's lock is left alone");
    } finally { box.done(); }
  });

  await t.test("uninstall waits for a setup the same way, and never makes the folder", () => {
    const box = fakeInstallHome();
    try {
      box.version("0.1.190");
      symlinkSync("app/0.1.190", join(box.root, "current"));
      plant(box, { pid: process.pid, start: startOf(process.pid) });
      const busy = box.run(uninstallScript({ lockWaitSeconds: 1 }));
      assert.match(busy.out, /^@@fail busy /m);
      assert.deepEqual(box.apps(), ["0.1.190"], "nothing removed");
      rmSync(join(box.root, ".lock"), { recursive: true });
      assert.equal(box.run(uninstallScript({ lockWaitSeconds: 1 })).code, 0);
      assert.equal(existsSync(join(box.root, "app")), false);
      assert.equal(existsSync(join(box.root, ".lock")), false);
      rmSync(box.root, { recursive: true });
      assert.equal(box.run(uninstallScript({})).code, 0);
      assert.equal(existsSync(box.root), false);
    } finally { box.done(); }
  });
});

test("nobody left to read what the script prints: it stops before switching, and the next run does the switch", posix, async () => {
  const box = fakeInstallHome();
  try {
    box.version("0.1.190");
    box.version("0.1.191");
    symlinkSync("app/0.1.190", join(box.root, "current"));
    const run = background(box, installScript({ version: "0.1.191", platform: "linux-x64" }));
    run.child.stdout.destroy();
    assert.equal(await run.done, 3);
    assert.equal(box.link("current"), "app/0.1.190", "still the version that was checked to answer");
    assert.deepEqual(box.apps(), ["0.1.190", "0.1.191"], "nothing is removed");
    assert.equal(existsSync(join(box.root, ".lock")), false, "the lock is let go");
    const next = box.install("0.1.191");
    assert.equal(next.code, 0, next.out);
    assert.deepEqual([box.link("current"), box.link("previous")], ["app/0.1.191", "app/0.1.190"]);
    assert.equal(existsSync(join(box.home, "npm-calls")), false, "npm is never run");
  } finally { box.done(); }
});

test("a version that isn't on the machine is never fetched, whatever the version there is", posix, () => {
  const box = fakeInstallHome();
  try {
    box.version("0.1.200");
    symlinkSync("app/0.1.200", join(box.root, "current"));
    // This app's 0.1.201 isn't there: refused, and the 0.1.200 that runs stays as it is.
    const refused = box.install("0.1.201");
    assert.match(refused.out, /^@@fail unpublished /m);
    assert.equal(refused.code, 1);
    assert.deepEqual(box.apps(), ["0.1.200"]);
    assert.equal(box.link("current"), "app/0.1.200");
    // The version there is what the app asks for when it is newer than the app's own: repaired as it is.
    const kept = box.install("0.1.200");
    assert.equal(kept.code, 0, kept.out);
    assert.match(kept.out, /^@@fact version=0\.1\.200$/m);
    assert.equal(existsSync(join(box.home, "npm-calls")), false, "npm is never run");
  } finally { box.done(); }
});

test("the preflight reads a pre-release as it is, and counts old versions as room the install frees", posix, () => {
  const box = fakeInstallHome();
  try {
    for (const version of ["0.1.180", "0.1.181", "0.1.192", "3.0.0-beta.1", "0.1.199"]) {
      box.version(version);
      writeFileSync(join(box.root, "app", version, "blob"), Buffer.alloc(3 * 1024 * 1024, 1));
    }
    writeFileSync(join(box.root, "app", "3.0.0-beta.1", "node_modules", "dmzbot", "package.json"), '{\n  "name": "dmzbot",\n  "version": "3.0.0-beta.1"\n}\n');
    symlinkSync("app/3.0.0-beta.1", join(box.root, "current"));
    symlinkSync("app/0.1.192", join(box.root, "previous"));
    // 0.1.199 is the version this app installs: already there, so kept, not room.
    const facts = parseFacts(box.run(preflightScript({ port: 64_999, version: "0.1.199" })).out);
    assert.equal(facts.installed, "3.0.0-beta.1");
    assert.ok(Number(facts.reclaim_mb) >= 5 && Number(facts.reclaim_mb) < 9, `two old versions, about 6 MB: ${facts.reclaim_mb}`);
    assert.equal(facts.exec, "yes");
    assert.equal(existsSync(join(box.root, ".exec-check")), false, "the check leaves nothing behind");
    assert.deepEqual(box.apps(), ["0.1.180", "0.1.181", "0.1.192", "0.1.199", "3.0.0-beta.1"], "the preflight removes nothing");
  } finally { box.done(); }
});

test("the verdict: room old versions take counts as free, and a home that can't run programs is refused", () => {
  const facts = { os: "Linux", arch: "x86_64", home: "/home/maus", libc: "glibc", fetch: "curl", sha: "sha256sum", tar: "yes", systemd_user: "yes", linger: "yes", installed: "0.1.190" };
  assert.equal(preflightVerdict({ ...facts, disk_mb: "300" }).blocker, "disk");
  assert.equal(preflightVerdict({ ...facts, disk_mb: "300", reclaim_mb: "400" }).ok, true);
  assert.equal(preflightVerdict({ ...facts, disk_mb: "300", reclaim_mb: "junk" }).blocker, "disk");
  assert.equal(preflightVerdict({ ...facts, disk_mb: "9000", exec: "no" }).blocker, "noexec");
  assert.equal(preflightVerdict({ ...facts, disk_mb: "9000", exec: "unknown" }).ok, true, "only a failed run refuses");
});

test("downloads give up on a stalled connection and try again, with the download failure as before", () => {
  const script = installScript({ version: "0.1.193", platform: "linux-x64" });
  assert.match(script, /curl -fsSL --connect-timeout 20 --speed-limit 51200 --speed-time 30 --max-time 900 --retry 3 /);
  assert.match(script, /wget -q -T 30 -t 4 /);
  assert.match(script, /\|\| fail download /);
  assert.doesNotMatch(script, /npm (view|install)/, "no download of the package, ever");
  assert.match(installScript({ version: "3.0.0-beta.1", platform: "linux-x64" }), /^VERSION='3\.0\.0-beta\.1'$/m);
});

test("semver order", () => {
  assert.equal(compareVersions("0.1.100", "0.1.99"), 1);
  assert.equal(compareVersions("0.1.193", "0.1.193"), 0);
  assert.equal(compareVersions("0.1.9", "0.2.0"), -1);
  assert.equal(compareVersions("1.0.0-beta.1", "1.0.0"), -1);
  assert.equal(compareVersions("3.0.0-beta.1", "0.1.193"), 1);
  assert.equal(compareVersions("1.0.0-alpha.10", "1.0.0-alpha.2"), 1);
  assert.equal(compareVersions("1.0.0-alpha", "1.0.0-beta"), -1);
  assert.equal(compareVersions("1.0.0-1", "1.0.0-alpha"), -1);
  assert.equal(compareVersions("1.0.0+build", "1.0.0"), 0);
  for (const bad of ["", "none", "1.2", "v1.2.3", undefined]) assert.equal(compareVersions(bad, "1.2.3"), null, String(bad));
});

test("an install is known by the id it wrote there and the user, never by the machine's own id or keys", () => {
  const facts = { install_id: "0f1e2d3c4b5a69788796a5b4c3d2e1f0", user: "maus" };
  const key = installKey(facts);
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.equal(installKey({ ...facts, machine_id: "4c4c4544004d3510804bb4c04f4e3732", hostname: "ubuntu" }), key);
  assert.notEqual(installKey({ ...facts, user: "other" }), key, "another user there is another install");
  assert.notEqual(installKey({ ...facts, install_id: "1f1e2d3c4b5a69788796a5b4c3d2e1f0" }), key, "a template clone has its own id");
  assert.equal(installKey({ user: "maus", install_id: "" }), null);
  assert.equal(installKey({ ...facts, user: "" }), null);
  assert.equal(installKey({ user: "maus", install_id: "$(id)" }), null);
});

test("ssh's own words when the far end hangs up", () => {
  assert.equal(sshProblem("Connection to 203.0.113.7 closed by remote host."), "unreachable");
});
