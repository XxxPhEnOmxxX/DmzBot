// Which turns get the `computer` tool in server mode. Every kind of computer reaches the engine through one slot, so
// cutting that slot would take the VPS and the cloud computer away without any other test noticing. Fake `docker` and
// `ssh` on DMZ_EXTRA_PATH stand in for the VPS, and a fake Boat API (DMZ_BOAT_API) for the cloud.
import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  BASE_IMAGE_DIGEST,
  BASE_IMAGE_LABEL,
  CUA_DRIVER_VERSION,
  DRIVER_LABEL,
  IMAGE_LAYER_LABEL,
  IMAGE_LAYER_VERSION,
  MANAGED_LABEL,
} from "../container-computer.ts";
import { VPS_CONTAINER_LABEL, VPS_IMAGE, VPS_MANAGED_LABEL, VPS_VIEWER_LABEL } from "../vps-computer.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Mount = { command: string; args: string[]; env: Record<string, string> };

const CONTAINER_ID = "b".repeat(64);
const IMAGE_ID = `sha256:${"a".repeat(64)}`;
const IMAGE_LABELS = {
  [MANAGED_LABEL]: "1",
  [DRIVER_LABEL]: CUA_DRIVER_VERSION,
  [BASE_IMAGE_LABEL]: BASE_IMAGE_DIGEST,
  [IMAGE_LAYER_LABEL]: IMAGE_LAYER_VERSION,
};
const IMAGE = [{ Id: IMAGE_ID, Config: { Labels: IMAGE_LABELS } }];
// The fake docker puts the name it was asked about in __NAME__: the container's name comes from the bot's id.
const CONTAINER = [{
  Id: CONTAINER_ID,
  Name: "/__NAME__",
  Image: IMAGE_ID,
  Config: {
    Image: VPS_IMAGE,
    Env: ["VNC_PW=synthetic-viewer-secret"],
    Labels: { ...IMAGE_LABELS, [VPS_MANAGED_LABEL]: "1", [VPS_CONTAINER_LABEL]: "__NAME__", [VPS_VIEWER_LABEL]: "1" },
  },
  State: { Running: true },
  NetworkSettings: { Networks: { bridge: { IPAddress: "172.17.0.5" } } },
  Mounts: [],
  HostConfig: {
    Binds: [], VolumesFrom: [], NetworkMode: "bridge", PortBindings: {}, PublishAllPorts: false,
    Memory: 4 * 1024 ** 3, MemorySwap: 4 * 1024 ** 3, NanoCpus: 2_000_000_000, PidsLimit: 512,
    CapDrop: ["ALL"], CapAdd: ["CAP_SETUID", "CAP_SETGID"], Privileged: false, PidMode: "", IpcMode: "private",
    UTSMode: "", ShmSize: 512 * 1024 ** 2, Devices: [], DeviceRequests: [], SecurityOpt: [], UsernsMode: "",
    CgroupnsMode: "private", OomKillDisable: false, AutoRemove: false, RestartPolicy: { Name: "unless-stopped", MaximumRetryCount: 0 },
  },
}];

const FAKE_DOCKER = `#!/bin/sh
# The fixture's server has only node's own folder on PATH, which holds cat and sed on some machines and not on others.
PATH=/usr/bin:/bin
case "$*" in
  *" version "*) echo "29.0.0" ;;
  *" container ls "*) echo "${CONTAINER_ID}" ;;
  *" image inspect "*) cat "$FAKE_DOCKER_DIR/image.json" ;;
  *" exec "*"--version"*) echo "cua-driver ${CUA_DRIVER_VERSION}" ;;
  *" exec "*"health_report"*) echo '{"schema_version":"1","overall":"ok","checks":[]}' ;;
  *" exec "*"status"*) echo "running" ;;
  *" exec "*) echo "{}" ;;
  *" run "* | *" start "* | *" stop "* | *" rm -f "*) : ;;
  *" inspect "*)
    for arg in "$@"; do name="$arg"; done
    case "$name" in ${CONTAINER_ID}) name=$(cat "$FAKE_DOCKER_DIR/name") ;; *) printf '%s' "$name" > "$FAKE_DOCKER_DIR/name" ;; esac
    sed "s|__NAME__|$name|g" "$FAKE_DOCKER_DIR/container.json" ;;
  *) echo "unexpected docker invocation: $*" >&2; exit 64 ;;
esac
`;

let server: IdentityServer;
let boat: Server;
let folder: string;
let owner: string;
const rows: { id: string; state: string; name: string }[] = [];

// The fake programs are POSIX shell scripts, like the other process fixtures.
describe.skipIf(process.platform === "win32")("the computer tool of a turn in server mode", () => {
  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-computer-mount-"));
    writeFileSync(join(folder, "docker"), FAKE_DOCKER);
    chmodSync(join(folder, "docker"), 0o755);
    // The server opens an SSH connection of its own ahead of docker's; here it always succeeds and reaches nothing.
    writeFileSync(join(folder, "ssh"), "#!/bin/sh\nexit 0\n");
    chmodSync(join(folder, "ssh"), 0o755);
    writeFileSync(join(folder, "image.json"), JSON.stringify(IMAGE));
    writeFileSync(join(folder, "container.json"), JSON.stringify(CONTAINER));
    boat = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        const send = (status: number, payload: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(payload));
        const [, id, verb] = /\/sandboxes(?:\/([^/?]+))?(?:\/([^/?]+))?/.exec(req.url ?? "") ?? [];
        if (!id && req.method === "GET") return send(200, { ok: true, sandboxes: rows, pageInfo: { nextCursor: null } });
        if (!id && req.method === "POST") {
          const row = { id: `bx_${"23456789"[rows.length]}3456789`, state: "ready", name: "" };
          rows.push(row);
          return send(201, { ok: true, sandbox: row });
        }
        const row = rows.find((candidate) => candidate.id === id);
        if (!row) return send(404, { ok: false, code: "not_found", message: "Not found" });
        if (!verb && req.method === "PATCH") row.name = (JSON.parse(raw) as { name: string }).name;
        if (!verb) return send(200, { ok: true, sandbox: row });
        send(200, verb === "desktop" ? { desktopUrl: `https://desktop.invalid/${row.id}` } : { exitCode: 0, stdout: "", stderr: "" });
      });
    });
    await new Promise<void>((resolve) => boat.listen(0, "127.0.0.1", resolve));
    server = await startIdentityServer({
      DMZ_EXTRA_PATH: folder,
      FAKE_DOCKER_DIR: folder,
      DMZ_BOAT_API: `http://127.0.0.1:${(boat.address() as AddressInfo).port}/api/v1`,
    });
    owner = server.ownerCookie();
    const saved = await server.answer("PUT", "/api/config", owner, {}, { vps: { sshAlias: "synthetic-vps" }, box: { token: "synthetic-boat-token" } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  }, 120_000);
  afterAll(async () => {
    await server?.stop();
    boat?.closeAllConnections();
    await new Promise((resolve) => boat?.close(resolve));
    await removeTempDir(folder);
  });

  /** The tools of the engine's turn for a new bot set up with `computer`. */
  async function mountedFor(name: string, computer: Record<string, string>): Promise<Record<string, Mount>> {
    const bot = await newBot(name, computer);
    return (await turn(`/api/bots/${bot.id}/messages`, bot.threadId)).mcpServers;
  }

  async function newBot(name: string, settings: Record<string, string>): Promise<{ id: string; threadId: string }> {
    const bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name }, "computer", "browser"))).body.bot as { id: string; threadId: string };
    const patched = await server.answer("PATCH", `/api/bots/${bot.id}`, owner, {}, settings);
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    return bot;
  }

  /** Sends a new line to `path` and reads what the engine got for it. */
  async function turn(path: string, threadId: string): Promise<{ prompt: string; mcpServers: Record<string, Mount> }> {
    const text = `open the report ${randomUUID()}`;
    const sent = await server.answer("POST", path, owner, {}, { text, sendId: randomUUID() });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    let dump: { prompt: unknown; mcpConfig: { mcpServers: Record<string, Mount> } } | undefined;
    try {
      await vi.waitFor(() => {
        dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
        expect(JSON.stringify(dump!.prompt)).toContain(text);
      }, { timeout: 45_000, interval: 100 });
    } catch (error) {
      // The turn stopped before the engine: what the conversation and the server said is the reason.
      const thread = (await server.answer("GET", `/api/threads/${threadId}/messages`, owner)).body;
      throw new Error(`the engine never got the turn.\nconversation: ${JSON.stringify(thread).slice(-2000)}\nserver: ${server.output().slice(-3000)}`, { cause: error });
    }
    return { prompt: JSON.stringify(dump), mcpServers: dump!.mcpConfig.mcpServers };
  }

  it("is the VPS computer's for a bot that works on the VPS", async () => {
    const { computer } = await mountedFor("Vera", { computer: "cloud", cloudBackend: "vps" });
    expect(computer?.args.join(" "), server.output().slice(-3000)).toMatch(/vps-container-mcp/);
  }, 90_000);

  it("is the cloud computer's for a bot that works in the cloud", async () => {
    const { computer } = await mountedFor("Nuno", { computer: "cloud", cloudBackend: "box" });
    expect(computer?.args.join(" "), server.output().slice(-3000)).toMatch(/harness-mcp-proxy\.(ts|js) computer$/);
  }, 90_000);

  it("is not there for a bot with no computer", async () => {
    const tools = await mountedFor("Sofia", { computer: "off" });
    expect(Object.keys(tools)).toContain("agents");
    expect(tools).not.toHaveProperty("computer");
  }, 90_000);

  it("is the VPS computer's for a VPS bot's turn in a room", async () => {
    const bot = await newBot("Rita", { computer: "cloud", cloudBackend: "vps" });
    const room = (await server.answer("POST", "/api/groups", owner, {}, { name: "Reports", memberIds: [bot.id] })).body.group as { id: string; threadId: string };
    const { mcpServers } = await turn(`/api/groups/${room.id}/messages`, room.threadId);
    expect(mcpServers.computer?.args.join(" "), server.output().slice(-3000)).toMatch(/vps-container-mcp/);
  }, 90_000);

  it("is the team computer's for a bot of that team, and a take pauses the whole team", async () => {
    const requestId = randomUUID();
    const created = await server.answer("POST", "/api/team-computers", owner, {}, { requestId, name: "Ops desktop", acknowledgeCost: true });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const ada = await newBot("Ada", { section: "Ops" });
    const bia = await newBot("Bia", { section: "Ops" });
    const assigned = await server.answer("PATCH", `/api/team-computers/${requestId}`, owner, {}, { general: true, acknowledgeSharedAccess: true });
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);

    const { mcpServers } = await turn(`/api/bots/${ada.id}/messages`, ada.threadId);
    expect(mcpServers.computer?.args.join(" "), server.output().slice(-3000)).toMatch(/harness-mcp-proxy\.(ts|js) computer$/);

    const held = async () => (await server.answer("GET", `/api/bots/${bia.id}/computer/control`, owner)).body.held;
    const took = await server.answer("POST", `/api/bots/${ada.id}/computer/control`, owner, {}, { action: "take" });
    expect(took.status, JSON.stringify(took.body)).toBe(200);
    expect(await held()).toBe(true);
    await server.answer("POST", `/api/bots/${ada.id}/computer/control`, owner, {}, { action: "release" });
    expect(await held()).toBe(false);
  }, 90_000);

  it("leaves the VPS desktop viewer answering for a VPS bot", async () => {
    const bot = await newBot("Vasco", { computer: "cloud", cloudBackend: "vps" });
    const viewer = await server.answer("GET", `/api/desktop-viewer/vps/${bot.id}`, owner);
    // Not opened yet: a route or a target that had gone would say 404.
    expect(viewer.status, JSON.stringify(viewer.body)).toBe(409);
  }, 90_000);

  it("signs a provider in through the page's own two steps", async () => {
    const instances = await server.answer("GET", "/api/instances", owner);
    expect(instances.body.claudeSignIn).toBe("in-app");
  });

  it.each(["local", "vm"])("is the built-in browser, with no computer tool, for a bot saved on the %s computer, which no server has", async (computer) => {
    const bot = await newBot(`Lia ${computer}`, { computer });
    const { prompt, mcpServers } = await turn(`/api/bots/${bot.id}/messages`, bot.threadId);
    expect(mcpServers).not.toHaveProperty("computer");
    expect(mcpServers).toHaveProperty("browser");
    // The browser is on here, so there is nothing to explain: no Off note and no word of the saved place.
    expect(prompt).not.toContain("setting is Off");
    expect(prompt).not.toContain("this computer on this system");
  }, 90_000);
});
