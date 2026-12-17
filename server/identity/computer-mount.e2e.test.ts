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
    boat = createServer((_req, res) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ sandboxes: [], data: [] })));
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
    const bot = (await server.answer("POST", "/api/bots", owner, {}, { name })).body.bot as { id: string; threadId: string };
    const patched = await server.answer("PATCH", `/api/bots/${bot.id}`, owner, {}, computer);
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    const text = `open the report ${randomUUID()}`;
    const sent = await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { text, sendId: randomUUID() });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    let dump: { prompt: unknown; mcpConfig: { mcpServers: Record<string, Mount> } } | undefined;
    try {
      await vi.waitFor(() => {
        dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
        expect(JSON.stringify(dump!.prompt)).toContain(text);
      }, { timeout: 45_000, interval: 100 });
    } catch (error) {
      // The turn stopped before the engine: what the conversation and the server said is the reason.
      const thread = (await server.answer("GET", `/api/threads/${bot.threadId}/messages`, owner)).body;
      throw new Error(`the engine never got the turn.\nconversation: ${JSON.stringify(thread).slice(-2000)}\nserver: ${server.output().slice(-3000)}`, { cause: error });
    }
    return dump!.mcpConfig.mcpServers;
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
});
