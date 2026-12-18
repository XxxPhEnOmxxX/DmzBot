// The real server (server mode, the signed-in owner) after an app update, with a fake docker standing in for a VPS: a bot whose VPS desktop still runs the
// previous image gets no computer, and is told that the person can replace it.
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { VPS_OUTDATED_HINT } from "./desktop-updates.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";
import { fixtureApi, serverModeEnvironment, type FixtureApi } from "./testing/fixture-fetch.ts";
import { seedOwner, type FixtureOwner } from "./testing/server-fixture.ts";
import { VPS_CONTAINER_LABEL, VPS_MANAGED_LABEL, vpsContainerName } from "./vps-computer.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
// Two VPS hosts that answer like Docker over SSH: neither has the image for this release, old-vps holds a bot's container on
// the previous one and new-vps none. The sealed server gives its children no system folder on PATH, and sed lives there.
const FAKE_DOCKER = `#!/bin/sh
PATH="/usr/bin:/bin:$PATH"
printf '%s\\n' "$*" >> "$FAKE_DOCKER_LOG"
case "$*" in
  *" image inspect "*) echo "Error response from daemon: No such image: dmzbot" >&2; exit 1 ;;
  *" container ls "*) ;;
  "-H ssh://old-vps inspect "*) for arg in "$@"; do name="$arg"; done; sed "s|__NAME__|$name|g" "$FAKE_DOCKER_DIR/vps-container.json" ;;
  *" inspect "*) for arg in "$@"; do name="$arg"; done; echo "Error: No such object: $name" >&2; exit 1 ;;
  *) echo "unexpected docker invocation: $*" >&2; exit 64 ;;
esac
`;
const FAKE_SSH = `#!/bin/sh
if [ "$1" = "-F" ]; then shift 2; fi
case "$*" in
  "-O check -- old-vps"|"-O check -- new-vps") exit 255 ;;
  "-o BatchMode=yes -o PermitLocalCommand=no -T -- old-vps true"|"-o BatchMode=yes -o PermitLocalCommand=no -T -- new-vps true") exit 0 ;;
  *) echo "unexpected fixture SSH command: $*" >&2; exit 64 ;;
esac
`;
const OLD_VPS_CONTAINER = JSON.stringify([{
  Id: "c".repeat(64), Name: "/__NAME__", Image: `sha256:${"d".repeat(64)}`,
  Config: { Image: "localhost/dmzbot/cua-local-vm:driver-0.20.0-v5", Env: ["VNC_PW=fixture"],
    Labels: { [VPS_MANAGED_LABEL]: "1", [VPS_CONTAINER_LABEL]: "__NAME__" } },
  State: { Running: true }, NetworkSettings: { Networks: { bridge: { IPAddress: "172.17.0.9" } } }, Mounts: [], HostConfig: {},
}]);

describe.skipIf(process.platform === "win32")("a bot's old desktop after an app update", () => {
  let home = "";
  let data = "";
  let dumpFile = "";
  let finishFile = "";
  let fakeBin = "";
  let output = "";
  let child: ChildProcess | null = null;
  let base = "";
  // The owner is seeded once, at the first boot; the data folder keeps them for the next.
  let owner: FixtureOwner | null = null;
  // Each boot listens on a port of its own, so the proxy requests are rebuilt for it.
  let ownerApi: FixtureApi | null = null;

  const api = (method: string, path: string, body?: unknown) => ownerApi!(method, path, body);
  const apiOk = async (method: string, path: string, body?: unknown) => {
    const result = await api(method, path, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(400);
    return result.body;
  };
  async function until<T>(read: () => T | Promise<T>, accept: (value: T) => boolean, what: string, timeoutMs = 20_000): Promise<T> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const value = await read();
      if (accept(value)) return value;
      if (Date.now() >= end) throw new Error(`${what} never happened: ${JSON.stringify(value)}\n${output.slice(-2000)}`);
      await new Promise(resolve => setTimeout(resolve, 40));
    }
  }
  /** The dump is rewritten by every dispatch; this waits for the turn that was sent `text`. */
  const dumpFor = (text: string) => until<any>(() => {
    if (!existsSync(dumpFile)) return null;
    try {
      const sent = JSON.parse(readFileSync(dumpFile, "utf8"));
      return JSON.stringify(sent.prompt ?? "").includes(text) ? sent : null;
    } catch { return null; }
  }, Boolean, `the turn for "${text}"`);
  const idle = (botId: string, threadId: string) => until(() => api("GET", "/api/bots?messages=0").then(({ body }) =>
    body.bots.find((bot: any) => bot.id === botId)?.tasks.find((task: any) => task.threadId === threadId)), task => !task?.busy, "the turn ending");
  const send = async (botId: string, text: string) => {
    const { task } = await apiOk("POST", `/api/bots/${botId}/tasks`, {});
    await apiOk("POST", `/api/bots/${botId}/messages`, { text, threadId: task.threadId });
    return task.threadId as string;
  };
  const finish = async (botId: string, threadId: string) => {
    writeFileSync(finishFile, "finish");
    await idle(botId, threadId);
    rmSync(finishFile, { force: true });
  };
  async function start() {
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    output = "";
    const proc = spawn(process.execPath, [join(ROOT, "server/index.ts")], {
      cwd: ROOT, env: {
        ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}),
        PATH: dirname(process.execPath), ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        HOME: home, USERPROFILE: home, DMZ_DATA_DIR: data,
        APPDATA: join(home, "appdata"), LOCALAPPDATA: join(home, "localappdata"),
        TEMP: home, TMP: home, TMPDIR: home,
        DMZ_PORT: String(port), DMZ_WEBHOOK_PORT: String(port + 1), DMZ_STATIC_DIR: join(home, "static"), DMZ_EXTRA_PATH: fakeBin,
        FAKE_DOCKER_DIR: fakeBin, FAKE_DOCKER_LOG: join(fakeBin, "docker.log"), DMZ_TEST_SEALED_PATH: "1",
        ...serverModeEnvironment(process.env),
      }, stdio: ["ignore", "pipe", "pipe"],
    });
    child = proc;
    proc.stdout!.on("data", chunk => { output += chunk; });
    proc.stderr!.on("data", chunk => { output += chunk; });
    await until(async () => {
      if (proc.exitCode !== null) throw new Error(`server exited during boot:\n${output}`);
      try { return (await fetch(base + "/api/health")).ok; } catch { return false; }
    }, Boolean, "the server starting");
    owner ??= seedOwner(data, base);
    ownerApi = fixtureApi(base, { cookie: owner.auth.cookie });
    // Chief first makes the seeded bot its team's Chief, which answers a teammate's failed run with a Problems to look at turn
    // of its own that quotes the failed request, on this computer: dumpFor would take it for the turn under test. Stepped
    // down, each dump is the test's own. Only the first boot finds it a Chief.
    const seeded = (await apiOk("GET", "/api/bots?messages=0")).bots.find((bot: any) => bot.chiefOfStaff);
    if (seeded) await apiOk("PATCH", `/api/bots/${seeded.id}`, { chiefOfStaff: false });
  }
  async function stop() {
    if (!child) return;
    const proc = child;
    child = null;
    writeFileSync(finishFile, "finish");
    await waitForExit(proc, { signal: "SIGTERM" });
    rmSync(finishFile, { force: true });
  }

  beforeAll(() => {
    home = mkdtempSync(join(tmpdir(), "dmz-desktop-updates-"));
    data = join(home, "data");
    dumpFile = join(home, "dump.json");
    finishFile = join(home, "finish");
    fakeBin = join(home, "fakebin");
    mkdirSync(data);
    mkdirSync(fakeBin);
    mkdirSync(join(home, "static", "assets"), { recursive: true });
    writeFileSync(join(home, "static", "index.html"), "<title>Old desktops</title>");
    writeFileSync(join(home, "static", "assets", "test.css"), "body{}");
    writeFileSync(join(fakeBin, "docker"), FAKE_DOCKER, { mode: 0o755 });
    chmodSync(join(fakeBin, "docker"), 0o755);
    writeFileSync(join(fakeBin, "ssh"), FAKE_SSH, { mode: 0o755 });
    writeFileSync(join(fakeBin, "vps-container.json"), OLD_VPS_CONTAINER);
    writeFileSync(join(data, "config.json"), JSON.stringify({ instances: { claude: {
      driver: "claudeAgent", config: { cli: join(ROOT, "server/testing/fake-claude-cli.ts") },
      environment: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_DUMP: dumpFile, FAKE_CLAUDE_SLOW_FINISH_GATE: finishFile },
    } } }));
  });
  afterAll(async () => {
    await stop();
    if (home) await removeTempDir(home);
  });
  afterEach(async () => {
    await stop();
    rmSync(dumpFile, { force: true });
  });

  // A bot on its own server while the default is new-vps: a check made on the default would find nothing there to update.
  it.each([
    { server: "the default VPS", name: "Old VPS Bot", defaultAlias: "old-vps", botAlias: undefined },
    { server: "its own VPS", name: "Own VPS Bot", defaultAlias: "new-vps", botAlias: "old-vps" },
  ])("gives an Auto chat no computer while its desktop on $server runs an older version", async ({ name, defaultAlias, botAlias }) => {
    rmSync(join(fakeBin, "docker.log"), { force: true });
    await start();
    expect((await api("PUT", "/api/config", { vps: { sshAlias: defaultAlias } })).status).toBe(200);
    const { bot } = await apiOk("POST", "/api/bots", { name, browser: false });
    await apiOk("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "vps", computer: null, ...(botAlias ? { vpsAlias: botAlias } : {}) });
    const threadId = await send(bot.id, "Check the VPS desktop.");
    const sent = await dumpFor("Check the VPS desktop.");
    expect(sent.mcpConfig?.mcpServers?.computer, "an outdated VPS desktop is not mounted").toBeUndefined();
    expect(readFileSync(join(fakeBin, "docker.log"), "utf8")).toContain(`-H ssh://old-vps inspect ${vpsContainerName(bot.id)}`);
    // Nor can the bot pick it: select_computer says why, and what the person can do.
    const token = sent.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN as string;
    const select = () => fetch(`${base}/api/internal/computer/select`, {
      headers: { authorization: `Bearer ${token}` },
    }).then(async (response) => ({ status: response.status, body: await response.json() as any }));
    const offered = (await select()).body.options as any[];
    expect(offered.find(option => option.surface === "cloud").reason).toContain(VPS_OUTDATED_HINT);
    await finish(bot.id, threadId);
  }, 60_000);
});
