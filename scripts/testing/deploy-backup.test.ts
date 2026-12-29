// Every key, address and recipient here is made up for the test.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createDataEngine } from "../../server/data/engine.ts";
import { startDataSnapshots } from "../../server/data/snapshot.ts";

const DEPLOY = join(import.meta.dirname, "..", "..", "deploy");
const BACKUP = join(DEPLOY, "backup.sh");
const RESTORE = join(DEPLOY, "restore.sh");
const posix = process.platform !== "win32";
const RECIPIENT = "age1fakerecipientforthistest";
const SQLITE = "SQLite format 3\0";

// Stand-ins for what the VM has: docker compose (exec runs here, with /data mapped to the install's data folder),
// sqlite3 inside the container, age, and a copy command. Each writes what it was asked to a log.
const FAKES: Record<string, string> = {
  docker: `#!/bin/bash
printf 'docker %s\\n' "$*" >> "$FAKE_LOG"
[ "$1" = compose ] || exit 64
shift
case $1 in
  exec)
    [ -e "$FAKE_STATE/down" ] && { echo 'service "dmz" is not running' >&2; exit 1; }
    shift; [ "$1" = -T ] && shift; [ "$1" = dmz ] || exit 64; shift
    args=(); for a in "$@"; do case $a in /data/*) args+=("$PWD/data\${a#/data}") ;; *) args+=("$a") ;; esac; done
    exec "\${args[@]}" ;;
  stop) [ "$2" = dmz ] || exit 64; touch "$FAKE_STATE/down" ;;
  up) rm -f "$FAKE_STATE/down" ;;
  run) printf 'revoke saw: %s\\n' "$(cat "$PWD/data/marker")" >> "$FAKE_LOG"; case "$*" in *sign-out*) exit "\${FAKE_SIGN_OUT_EXIT:-0}" ;; *) exit "\${FAKE_REVOKE_EXIT:-0}" ;; esac ;;
  *) exit 64 ;;
esac
`,
  sqlite3: `#!/bin/sh
printf 'sqlite3 %s\\n' "$*" >> "$FAKE_LOG"
[ "$1" = -bail ] && shift
case $2 in '.backup "'*'"') out=\${2#.backup \\"}; cp "$1" "\${out%\\"}" ;; *) exit 64 ;; esac
`,
  dmzbot: `#!/bin/sh
printf 'dmzbot %s\\n' "$*" >> "$FAKE_LOG"
[ "$1 $2" = "data snapshot" ] || exit 64
[ -z "$FAKE_SNAPSHOT_EXIT" ] || { echo "The database did not close, so it was not copied." >&2; exit "$FAKE_SNAPSHOT_EXIT"; }
printf 'snapshot of '; cat "$3"
`,
  age: `#!/bin/sh
printf 'age %s\\n' "$*" >> "$FAKE_LOG"
if [ "$1" = -d ]; then
  [ "$2" = -i ] || exit 64
  want=$(sed -n 's/^FAKE-AGE-SECRET-KEY //p' "$3")
  [ "$(head -n 1 "$4")" = "fake-age $want" ] || { echo "age: error: no identity matched any of the recipients" >&2; exit 1; }
  tail -n +2 "$4"
else
  [ "$1" = -r ] && [ "$3" = -o ] || exit 64
  { printf 'fake-age %s\\n' "$2"; cat; } > "$4"
fi
`,
  df: `#!/bin/sh
[ "$1" = -B1 ] && [ "$2" = --output=avail ] && [ -d "$3" ] && [ $# -eq 3 ] || { echo "df: not as GNU df takes it: $*" >&2; exit 1; }
printf 'Avail\n%s\n' "\${FAKE_DF_AVAIL:-1000000000000000}"
`,
  // The server's health through Caddy's socket, as the restore asks for it inside the container.
  curl: `#!/bin/sh
printf 'curl %s\\n' "$*" >> "$FAKE_LOG"
[ -z "$FAKE_UNHEALTHY" ] && [ ! -e "$FAKE_STATE/down" ] || exit 7
printf '{"ok":true}\\n'
`,
  "copy-off": `#!/bin/sh
printf 'copy-off %s\\n' "$*" >> "$FAKE_LOG"
exit "\${FAKE_COPY_EXIT:-0}"
`,
};

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Every file under `dir` with its content. */
function tree(dir: string, prefix = ""): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) Object.assign(files, tree(path, `${prefix}${name}/`));
    else files[`${prefix}${name}`] = readFileSync(path, "utf8");
  }
  return files;
}

function put(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** An installed VM: its data folder with three SQLite databases (one beside its WAL), a `.db` that is not SQLite and
 * other files, and install.env as the installer leaves it. */
/** A made-up VM. With copyScript, the installer's backup-copy.sh beside install.env (0700), named by BACKUP_COPY_SCRIPT. */
function vm(params: Record<string, string> = {}, copyScript?: string) {
  const root = mkdtempSync(join(tmpdir(), "dmz-backup-"));
  dirs.push(root);
  const install = join(root, "opt");
  const data = join(install, "data");
  const bin = join(root, "bin");
  const state = join(root, "state");
  const backups = join(root, "backups");
  const status = join(root, "status");
  mkdirSync(state);
  for (const [name, body] of Object.entries(FAKES)) {
    put(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  put(join(data, ".dmzbot", "identity.db"), `${SQLITE}people and sessions`);
  put(join(data, ".dmzbot", "server.db"), `${SQLITE}conversations`);
  put(join(data, ".dmzbot", "server.db-wal"), "a write not yet in the database");
  put(join(data, "my bot", "memory.db"), `${SQLITE}a bot's memory`);
  put(join(data, "workspace", "notes.db"), "not a database, only named like one");
  put(join(data, "workspace", "readme.txt"), "hello");
  put(join(data, "marker"), "before");
  // The data folder is a filesystem of its own on the VM (the disk quota), with ext4's lost+found at its root.
  mkdirSync(join(data, "lost+found"));
  const script = join(install, "backup-copy.sh");
  if (copyScript !== undefined) {
    put(script, copyScript);
    chmodSync(script, 0o700);
  }
  const env = { AGE_RECIPIENT: RECIPIENT, ...(copyScript === undefined ? {} : { BACKUP_COPY_SCRIPT: script }), ...params };
  put(join(install, "install.env"), `DOMAIN=dmz.example.test\n${Object.entries(env).map(([key, value]) => `${key}=${value}`).join("\n")}\n`);
  chmodSync(join(install, "install.env"), 0o600);
  const log = join(root, "log");
  writeFileSync(log, "");
  const key = join(root, "key.txt");
  const base = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log, FAKE_STATE: state, DMZ_INSTALL_DIR: install, DMZ_BACKUP_DIR: backups, DMZ_BACKUP_STATUS_DIR: status };
  const run = (script: string, args: string[], extra: Record<string, string> = {}, input?: string, cwd?: string) => {
    const result = spawnSync("bash", [script, ...args], { env: { ...base, ...extra }, encoding: "utf8", input, cwd });
    return { code: result.status, out: `${result.stdout}${result.stderr}` };
  };
  return {
    root, install, data, backups, key, script,
    status,
    env: base,
    backup: (extra: Record<string, string> = {}, args: string[] = []) => run(BACKUP, args, extra),
    restore: (args: string[], extra: Record<string, string> = {}, input?: string, cwd?: string) => run(RESTORE, args, extra, input, cwd),
    log: () => readFileSync(log, "utf8").trim().split("\n").filter(Boolean),
    clearLog: () => writeFileSync(log, ""),
    writeKey: (recipient = RECIPIENT) => writeFileSync(key, `FAKE-AGE-SECRET-KEY ${recipient}\n`),
    down: () => existsSync(join(state, "down")),
    /** The names inside a backup, read as the fake age wrote it. */
    members: (file: string) => spawnSync("bash", ["-c", 'tail -n +2 "$1" | tar -tf -', "list", file], { encoding: "utf8" }).stdout.trim().split("\n").sort(),
  };
}

const daily = (machine: ReturnType<typeof vm>) => existsSync(join(machine.backups, "daily")) ? readdirSync(join(machine.backups, "daily")).sort() : [];
const weekly = (machine: ReturnType<typeof vm>) => existsSync(join(machine.backups, "weekly")) ? readdirSync(join(machine.backups, "weekly")).sort() : [];

describe.skipIf(!posix)("deploy/backup.sh", () => {
  it("copies each SQLite database online, tars it with the other files, and encrypts it to the age recipient", () => {
    const machine = vm();
    const result = machine.backup({ DMZ_BACKUP_DAY: "2026-12-15" });
    expect(result.out).toContain("dmzbot-2026-12-15.tar.age");
    expect(result.code).toBe(0);

    expect(statSync(machine.backups).mode & 0o777).toBe(0o700);
    const file = join(machine.backups, "daily", "dmzbot-2026-12-15.tar.age");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, "utf8").split("\n")[0]).toBe(`fake-age ${RECIPIENT}`);
    const snapshots = machine.log().filter((line) => line.startsWith("sqlite3 ")).sort();
    expect(snapshots).toHaveLength(3);
    for (const db of [".dmzbot/identity.db", ".dmzbot/server.db", "my bot/memory.db"]) expect(snapshots.some((line) => line.includes(`/data/${db} .backup`))).toBe(true);

    const members = machine.members(file).filter((name) => !name.endsWith("/"));
    expect(members).toEqual([
      "databases/.dmzbot/identity.db", "databases/.dmzbot/server.db", "databases/my bot/memory.db",
      "data/marker", "data/workspace/notes.db", "data/workspace/readme.txt",
      "dmzbot-backup",
    ].sort());
    expect(machine.members(file), "the filesystem's own lost+found stays out").not.toContain("data/lost+found/");
    expect(readdirSync(machine.backups).sort(), "nothing in the clear is left beside the backups").toEqual([".lock", "daily", "weekly"]);
  });

  // DuckDB locks a database the server has open, and a raw copy can catch a write halfway (2026-12-27-08).
  it("takes each bot's DuckDB database from the running server, never the live file or its WAL", () => {
    const machine = vm();
    const db = ".dmzbot/bots/b1/data.duckdb";
    put(join(machine.data, db), "live");
    put(join(machine.data, `${db}.wal`), "half a write");
    put(join(machine.data, "workspace", "data.duckdb"), "a bot's own file, which the server never opens");
    expect(machine.backup({ DMZ_BACKUP_DAY: "2026-12-15" }).code).toBe(0);
    expect(machine.log().filter((line) => line.startsWith("dmzbot "))).toEqual([`dmzbot data snapshot ${join(machine.data, db)}`]);
    const members = machine.members(join(machine.backups, "daily", "dmzbot-2026-12-15.tar.age"));
    expect(members).toContain(`databases/${db}`);
    expect(members).toContain("data/workspace/data.duckdb");
    expect(members.filter((name) => name.startsWith(`data/${db}`))).toEqual([]);

    machine.writeKey();
    const restored = machine.restore([join(machine.backups, "daily", "dmzbot-2026-12-15.tar.age"), "--identity-file", machine.key]);
    expect(restored.code, restored.out).toBe(0);
    expect(readFileSync(join(machine.data, db), "utf8")).toBe("snapshot of live");
    expect(existsSync(join(machine.data, `${db}.wal`))).toBe(false);
  });

  it("writes nothing when a DuckDB database cannot be copied", () => {
    const machine = vm();
    put(join(machine.data, ".dmzbot", "bots", "b1", "data.duckdb"), "live");
    const result = machine.backup({ FAKE_SNAPSHOT_EXIT: "1" });
    expect(result.code).toBe(1);
    expect(result.out).toContain("did not close");
    expect(daily(machine)).toEqual([]);
    expect(readFileSync(join(machine.status, "last"), "utf8")).toContain("result=failed");
  });

  // The whole way: backup.sh, the real dmzbot command, a server holding the database open, and restore.sh.
  it("restores a database that was open in the server while it was backed up", async () => {
    const machine = vm();
    const dataDir = join(machine.data, ".dmzbot");
    const botFolder = (id: string) => join(dataDir, "bots", id);
    const socket = { DMZ_TUNNEL_SOCKET: join(machine.root, "state", "http.sock") };
    put(join(machine.root, "bin", "dmzbot"), `#!/bin/sh\nprintf 'dmzbot %s\\n' "$*" >> "$FAKE_LOG"\nexec "${process.execPath}" "${join(import.meta.dirname, "..", "..", "server", "dmzbot.ts")}" "$@"\n`);
    const engine = createDataEngine({ dataDir, botFolder });
    const server = startDataSnapshots({ engine, dataDir, env: socket })!;
    try {
      const open = await engine.forBot("b1");
      await open.run("CREATE TABLE t AS SELECT 41 AS n", { connection: "bot" });
      const code = await new Promise<number | null>((done) => {
        spawn("bash", [BACKUP], { env: { ...machine.env, ...socket, DMZ_BACKUP_DAY: "2026-12-15" }, stdio: ["ignore", "ignore", "inherit"] }).on("close", done);
      });
      expect(code).toBe(0);
      expect(machine.log()).toContain(`dmzbot data snapshot ${join(botFolder("b1"), "data.duckdb")}`);
      await open.run("UPDATE t SET n = 0", { connection: "bot" });
    } finally {
      server.close();
      await engine.closeAll();
    }
    machine.writeKey();
    const restored = machine.restore([join(machine.backups, "daily", "dmzbot-2026-12-15.tar.age"), "--identity-file", machine.key]);
    expect(restored.code, restored.out).toBe(0);
    const after = createDataEngine({ dataDir, botFolder });
    try {
      expect((await (await after.forBot("b1")).run("SELECT n FROM t", { connection: "panel" })).rows).toEqual([[41]]);
    } finally {
      await after.closeAll();
    }
  }, 60_000);

  it("keeps 7 daily and 4 weekly backups, the weekly one being the last of its week", () => {
    const machine = vm();
    const days = Array.from({ length: 30 }, (_, at) => new Date(Date.UTC(2026, 10, 1 + at)).toISOString().slice(0, 10));
    // The folder as the first 27 days leave it: pruning reads only the names. The last three days are real backups: one more
    // in its week, the last of its week, and the first of the next.
    for (const day of days.slice(20, 27)) put(join(machine.backups, "daily", `dmzbot-${day}.tar.age`), day);
    for (const week of ["W45", "W46", "W47", "W48"]) put(join(machine.backups, "weekly", `dmzbot-2026-${week}.tar.age`), week);
    for (const day of days.slice(27)) expect(machine.backup({ DMZ_BACKUP_DAY: day }).code).toBe(0);

    expect(daily(machine)).toEqual(days.slice(-7).map((day) => `dmzbot-${day}.tar.age`));
    // 29 November 2026 is a Sunday, the end of ISO week 48; 30 November is the Monday that starts week 49.
    expect(weekly(machine)).toEqual(["dmzbot-2026-W46.tar.age", "dmzbot-2026-W47.tar.age", "dmzbot-2026-W48.tar.age", "dmzbot-2026-W49.tar.age"]);
    const inode = (folder: string, name: string) => statSync(join(machine.backups, folder, `dmzbot-${name}.tar.age`)).ino;
    expect(inode("weekly", "2026-W49")).toBe(inode("daily", "2026-11-30"));
    expect(inode("weekly", "2026-W48")).toBe(inode("daily", "2026-11-29"));
  });

  it("hands the encrypted file to the copy script as $1, and keeps it here when the copy fails, without printing the script", () => {
    const machine = vm({}, 'copy-off --token not-a-real-secret remote:dmz "$1"\n');
    const file = join(machine.backups, "daily", "dmzbot-2026-12-15.tar.age");
    expect(machine.backup({ DMZ_BACKUP_DAY: "2026-12-15" }).code).toBe(0);
    expect(machine.log()).toContain(`copy-off --token not-a-real-secret remote:dmz ${file}`);

    const failed = machine.backup({ DMZ_BACKUP_DAY: "2026-12-16", FAKE_COPY_EXIT: "3" });
    expect(failed.code).not.toBe(0);
    expect(failed.out).toContain(`The copy off this host (${machine.script}`);
    expect(failed.out).toContain("exit 3");
    expect(failed.out).not.toContain("not-a-real-secret");
    expect(daily(machine)).toEqual(["dmzbot-2026-12-15.tar.age", "dmzbot-2026-12-16.tar.age"]);
  });

  // #10's NC (2026-12-15 22:30): with sh -c, the whole command, and a credential in it, was in sh's argv, which any
  // user of the VM reads in ps or /proc/PID/cmdline. Run by its path, only the path shows.
  it.runIf(process.platform === "linux")("runs the copy script by its path, so no command line on the VM holds what it says", () => {
    const seen = join(tmpdir(), `dmz-cmdlines-${process.pid}`);
    dirs.push(seen);
    // Every process of the VM is read: a mark made now, which no other command line can hold by chance.
    const secret = `fake-credential-${randomUUID()}`;
    const machine = vm({}, `: ${secret}
for f in /proc/[0-9]*/cmdline; do tr '\\0' ' ' < "$f" 2>/dev/null; echo; done > "$SEEN"
copy-off "$1"
`);
    expect(machine.backup({ DMZ_BACKUP_DAY: "2026-12-15", SEEN: seen }).code).toBe(0);
    const lines = readFileSync(seen, "utf8");
    // Yes or no, never the command lines themselves: a failure must not print every process of the machine.
    expect(lines.includes(secret), "a command line on the VM holds the copy script's text").toBe(false);
    expect(lines.includes(`sh ${machine.script} ${join(machine.backups, "daily", "dmzbot-2026-12-15.tar.age")}`), "sh SCRIPT FILE ran").toBe(true);
  });

  it.each([
    ["the copy script can be read by others", (machine: ReturnType<typeof vm>) => chmodSync(machine.script, 0o744), "backup-copy.sh must belong to"],
    ["the copy script can be changed by its group", (machine: ReturnType<typeof vm>) => chmodSync(machine.script, 0o770), "backup-copy.sh must belong to"],
    ["the copy script is not there", (machine: ReturnType<typeof vm>) => rmSync(machine.script), "which is not a file"],
  ])("runs nothing when %s", (_, change, named) => {
    const machine = vm({}, 'copy-off "$1"\n');
    change(machine);
    const result = machine.backup();
    expect(result.code).toBe(1);
    expect(result.out).toContain(named);
    expect(machine.log()).toEqual([]);
    expect(daily(machine)).toEqual([]);
  });

  it.each([
    ["install.env can be changed by others", (machine: ReturnType<typeof vm>) => chmodSync(join(machine.install, "install.env"), 0o622), "install.env"],
    ["there is no AGE_RECIPIENT", (machine: ReturnType<typeof vm>) => writeFileSync(join(machine.install, "install.env"), "DOMAIN=dmz.example.test\n", { mode: 0o600 }), "AGE_RECIPIENT"],
  ])("runs nothing when %s", (_, change, named) => {
    const machine = vm();
    change(machine);
    const result = machine.backup();
    expect(result.code).toBe(1);
    expect(result.out).toContain(named);
    expect(machine.log()).toEqual([]);
    expect(daily(machine)).toEqual([]);
  });

  it("writes a new backup only when its partition has the data's size and 5 GiB free, and keeps the ones it has", () => {
    const machine = vm();
    expect(machine.backup({ DMZ_BACKUP_DAY: "2026-12-14" }).code).toBe(0);
    const used = Number(spawnSync("du", ["-sx", "-B1", machine.data], { encoding: "utf8" }).stdout.split("\t")[0]);
    const needed = used + 5 * 1024 ** 3;
    machine.clearLog();

    const refused = machine.backup({ DMZ_BACKUP_DAY: "2026-12-15", FAKE_DF_AVAIL: String(needed - 1) });
    expect(refused.code).toBe(1);
    expect(refused.out).toContain("5 GiB");
    expect(refused.out).toContain(machine.backups);
    expect(machine.log(), "no database was copied").toEqual([]);
    expect(daily(machine)).toEqual(["dmzbot-2026-12-14.tar.age"]);
    expect(weekly(machine)).toEqual(["dmzbot-2026-W51.tar.age"]);
    expect(readdirSync(machine.backups).filter((name) => name.startsWith(".stage"))).toEqual([]);

    expect(machine.backup({ DMZ_BACKUP_DAY: "2026-12-15", FAKE_DF_AVAIL: String(needed) }).code).toBe(0);
    expect(daily(machine)).toEqual(["dmzbot-2026-12-14.tar.age", "dmzbot-2026-12-15.tar.age"]);
  });

  it("writes nothing when the server does not answer, and leaves no copy in the clear", () => {
    const machine = vm();
    writeFileSync(join(machine.root, "state", "down"), "");
    const result = machine.backup();
    expect(result.code).toBe(1);
    expect(result.out).toContain("docker compose");
    expect(daily(machine)).toEqual([]);
    expect(readdirSync(machine.backups).filter((name) => name.startsWith(".stage"))).toEqual([]);
  });
});

// The server reads this file (server/server-backup-alert.ts) through a read-only mount and warns who manages bots.
describe.skipIf(!posix)("deploy/backup.sh records how it ended", () => {
  const last = (machine: ReturnType<typeof vm>) => readFileSync(join(machine.status, "last"), "utf8");

  it("says ok after a backup, readable by the server's user", () => {
    const machine = vm();
    expect(machine.backup().code).toBe(0);
    expect(last(machine)).toMatch(/^result=ok\nat=\d+\n$/);
    expect(statSync(machine.status).mode & 0o777).toBe(0o755);
    expect(statSync(join(machine.status, "last")).mode & 0o777).toBe(0o644);
  });

  it.each([
    ["there is no room", { FAKE_DF_AVAIL: "1" }],
    ["the server does not answer", {}],
    ["the copy off this host fails", { FAKE_COPY_EXIT: "3" }],
  ])("says failed when %s, and ok again after the next one works", (name, extra) => {
    const machine = vm({}, 'copy-off "$1"\n');
    const down = join(machine.root, "state", "down");
    if (name === "the server does not answer") writeFileSync(down, "");
    expect(machine.backup(extra).code).toBe(1);
    expect(last(machine)).toMatch(/^result=failed\nat=\d+\n$/);
    rmSync(down, { force: true });
    expect(machine.backup().code).toBe(0);
    expect(last(machine)).toContain("result=ok");
  });

  it("records a failure it is told of by --record-failure, and runs nothing else", () => {
    const machine = vm();
    const result = machine.backup({}, ["--record-failure"]);
    expect(result.code, result.out).toBe(0);
    expect(last(machine)).toContain("result=failed");
    expect(machine.log()).toEqual([]);
    expect(daily(machine)).toEqual([]);
  });

  it("does not record the same failed run twice when the service's OnFailure= follows it", () => {
    const machine = vm();
    expect(machine.backup({ FAKE_DF_AVAIL: "1" }).code).toBe(1);
    const recorded = last(machine);
    spawnSync("sleep", ["1.1"]);
    expect(machine.backup({}, ["--record-failure"]).code).toBe(0);
    expect(last(machine)).toBe(recorded);
  });

  it("keeps the backup's own exit code when the outcome cannot be written", () => {
    const machine = vm();
    writeFileSync(machine.status, "a file where the folder should be");
    const result = machine.backup();
    expect(result.code, result.out).toBe(0);
    expect(result.out).toContain("could not record");
  });
});

describe("deploy/install.sh's backup", () => {
  const installer = readFileSync(join(DEPLOY, "install.sh"), "utf8");

  it("records the failure of a run that was cut off, through the service's OnFailure=", () => {
    expect(installer).toContain("OnFailure=dmzbot-backup-failed.service");
    expect(installer).toContain("/dmzbot-backup-failed.service");
    expect(installer).toContain("ExecStart=$INSTALL_DIR/backup.sh --record-failure");
  });

  it("shows the server how the backup ended, read-only", () => {
    expect(installer).toContain("- /var/lib/dmzbot-backup/status:/run/dmz-backup:ro");
  });
});

describe.skipIf(!posix)("deploy/restore.sh", () => {
  /** A VM with one backup of its data as it was, and the data changed since. */
  function backedUp() {
    const machine = vm();
    const before = tree(machine.data);
    expect(machine.backup({ DMZ_BACKUP_DAY: "2026-12-15" }).code).toBe(0);
    writeFileSync(join(machine.data, "marker"), "after");
    writeFileSync(join(machine.data, "workspace", "new.txt"), "made after the backup");
    machine.clearLog();
    return { machine, before, file: join(machine.backups, "daily", "dmzbot-2026-12-15.tar.age") };
  }
  const docker = (lines: string[]) => lines.filter((line) => line.startsWith("docker ") || line.startsWith("revoke ")).filter((line) => !line.startsWith("docker compose exec"));

  it("stops the server, puts the data back, ends every restored session, starts again, and removes the key", () => {
    const { machine, before, file } = backedUp();
    machine.writeKey();
    const mountPoint = statSync(machine.data).ino;
    const result = machine.restore([file, "--identity-file", machine.key]);
    expect(result.code, result.out).toBe(0);

    expect(docker(machine.log())).toEqual([
      "docker compose stop dmz",
      "docker compose run --rm --no-deps -T dmz dmzbot identity sessions revoke --all",
      "revoke saw: before",
      "docker compose up -d",
    ]);
    const { [".dmzbot/server.db-wal"]: _wal, ...withoutWal } = before;
    expect(tree(machine.data)).toEqual(withoutWal);
    expect(statSync(machine.data).ino, "the data folder itself stays, as a mount point must").toBe(mountPoint);
    expect(existsSync(join(machine.data, "lost+found"))).toBe(true);
    const aside = readdirSync(machine.install).filter((name) => name.startsWith("data.before-restore-"));
    expect(aside).toHaveLength(1);
    expect(tree(join(machine.install, aside[0]!))["marker"]).toBe("after");
    expect(result.out).toContain(aside[0]);
    expect(existsSync(machine.key), "the private key does not stay on the VM").toBe(false);
    expect(readdirSync(machine.install).filter((name) => name.startsWith(".restore"))).toEqual([]);
  });

  // The databases travel in a staging folder the backup makes with its own mode (0700, root), and laying them back with cp -a
  // gave that mode and owner to the folders that hold them: the server's user could no longer enter /data/.dmzbot, and
  // `identity sessions revoke` found no identity database there.
  it("leaves the folders that hold the databases with the mode and owner they had", () => {
    const machine = vm();
    chmodSync(join(machine.data, ".dmzbot"), 0o755);
    chmodSync(join(machine.data, "my bot"), 0o750);
    const modes = () => [".dmzbot", "my bot", "workspace"].map((name) => statSync(join(machine.data, name)).mode & 0o777);
    const before = modes();
    expect(machine.backup({ DMZ_BACKUP_DAY: "2026-12-15" }).code).toBe(0);
    machine.writeKey();
    const result = machine.restore([join(machine.backups, "daily", "dmzbot-2026-12-15.tar.age"), "--identity-file", machine.key]);
    expect(result.code, result.out).toBe(0);
    expect(modes()).toEqual(before);
    expect(statSync(join(machine.data, ".dmzbot", "identity.db")).mode & 0o777).toBe(statSync(join(machine.data, ".dmzbot", "server.db")).mode & 0o777);
  });

  it("takes the backup and the key by paths relative to where it was run", () => {
    const { machine } = backedUp();
    machine.writeKey();
    const result = machine.restore(["backups/daily/dmzbot-2026-12-15.tar.age", "--identity-file", "key.txt"], {}, undefined, machine.root);
    expect(result.code, result.out).toBe(0);
    expect(readFileSync(join(machine.data, "marker"), "utf8")).toBe("before");
    expect(existsSync(machine.key)).toBe(false);
  });

  it("reads the key from standard input when it is -", () => {
    const { machine, file } = backedUp();
    const result = machine.restore([file, "--identity-file", "-"], {}, `FAKE-AGE-SECRET-KEY ${RECIPIENT}\n`);
    expect(result.code, result.out).toBe(0);
    expect(readFileSync(join(machine.data, "marker"), "utf8")).toBe("before");
  });

  it("touches nothing when the key does not open the backup, and still removes the key", () => {
    const { machine, file } = backedUp();
    machine.writeKey("age1someoneelse");
    const result = machine.restore([file, "--identity-file", machine.key]);
    expect(result.code).toBe(1);
    expect(docker(machine.log())).toEqual([]);
    expect(readFileSync(join(machine.data, "marker"), "utf8")).toBe("after");
    expect(existsSync(machine.key)).toBe(false);
    expect(readdirSync(machine.install).filter((name) => name.startsWith(".restore"))).toEqual([]);
  });

  it("holds what bots would start by the messengers, which may not know who asked for no more since", () => {
    const machine = vm(), marker = join(machine.data, ".dmzbot", "messengers-restored");
    put(join(machine.data, ".dmzbot", "messengers.db"), `${SQLITE}messengers`);
    expect(machine.backup({ DMZ_BACKUP_DAY: "2026-12-15" }).code).toBe(0);
    expect(existsSync(marker)).toBe(false);
    machine.writeKey();
    const result = machine.restore([join(machine.backups, "daily", "dmzbot-2026-12-15.tar.age"), "--identity-file", machine.key]);
    expect(result.code, result.out).toBe(0);
    expect(statSync(marker).uid).toBe(statSync(join(machine.data, ".dmzbot")).uid);
    expect(result.out).toMatch(/what bots start by themselves .* is held until an administrator/i);
  });

  const SIGN_OUT = "docker compose run --rm --no-deps -T dmz dmzbot messengers sign-out --all", REVOKE = "docker compose run --rm --no-deps -T dmz dmzbot identity sessions revoke --all";
  function withMessengers() {
    const machine = vm();
    put(join(machine.data, ".dmzbot", "messengers.db"), `${SQLITE}messengers`);
    expect(machine.backup({ DMZ_BACKUP_DAY: "2026-12-15" }).code).toBe(0);
    machine.clearLog();
    machine.writeKey();
    return { machine, args: [join(machine.backups, "daily", "dmzbot-2026-12-15.tar.age"), "--identity-file", machine.key] };
  }

  it("signs the channels out before the server starts, and says they are to be paired again", () => {
    const { machine, args } = withMessengers(), result = machine.restore(args);
    expect(result.code, result.out).toBe(0);
    expect(docker(machine.log()).filter((line) => !line.startsWith("revoke saw"))).toEqual(["docker compose stop dmz", REVOKE, SIGN_OUT, "docker compose up -d"]);
    expect(result.out).toMatch(/channels paired by a code.* connect them again/i);
  });

  it("leaves the server stopped when the channels could not be signed out, and says how to go on", () => {
    const { machine, args } = withMessengers(), result = machine.restore(args, { FAKE_SIGN_OUT_EXIT: "1" });
    expect(result.code).toBe(1);
    expect(machine.down()).toBe(true);
    expect(result.out).toContain("dmzbot messengers sign-out --all && docker compose up -d");
    expect(result.out).toContain("data.before-restore-");
  });

  it("says to sign the channels out too, when it stops at the sessions of the people", () => {
    const { machine, args } = withMessengers(), result = machine.restore(args, { FAKE_REVOKE_EXIT: "1" });
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/identity sessions revoke --all && .*messengers sign-out --all && docker compose up -d/);
  });

  it("says it restored only once the server answers its healthcheck", () => {
    const { machine, file } = backedUp();
    machine.writeKey();
    const result = machine.restore([file, "--identity-file", machine.key]);
    expect(result.code, result.out).toBe(0);
    const log = machine.log();
    expect(log.slice(log.indexOf("docker compose up -d") + 1).join("\n")).toContain("http://localhost/api/health");
  });

  it("fails, saying where to look and where the old data is, when the server does not become healthy in time", () => {
    const { machine, file } = backedUp();
    machine.writeKey();
    const result = machine.restore([file, "--identity-file", machine.key], { FAKE_UNHEALTHY: "1", DMZ_RESTORE_WAIT_S: "1" });
    expect(result.code).toBe(1);
    expect(result.out).toContain("did not become healthy within 1 seconds");
    expect(result.out).toContain("docker compose logs dmz");
    expect(result.out).toContain("data.before-restore-");
    expect(result.out).not.toContain("Restored ");
    expect(existsSync(machine.key)).toBe(false);
  });

  it("leaves the server stopped when the restored sessions could not be ended, and says how to go on", () => {
    const { machine, file } = backedUp();
    machine.writeKey();
    const result = machine.restore([file, "--identity-file", machine.key], { FAKE_REVOKE_EXIT: "1" });
    expect(result.code).toBe(1);
    expect(docker(machine.log()).at(-1)).toBe("revoke saw: before");
    expect(machine.down()).toBe(true);
    expect(result.out).toContain("identity sessions revoke --all");
    expect(result.out).toContain("data.before-restore-");
    expect(existsSync(machine.key)).toBe(false);
  });

  it.each([[[]], [["only-a-file.tar.age"]], [["--identity-file", "key.txt"]], [["a", "b", "--identity-file", "key.txt"]]])(
    "explains a wrong command %j", (args) => {
      expect(vm().restore(args).code).toBe(2);
    });
});
