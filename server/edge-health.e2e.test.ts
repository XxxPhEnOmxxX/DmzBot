// The server's health as the Compose healthcheck asks it (2026-12-12-09, Task 6, Q235): through Caddy's socket
// (DMZ_TUNNEL_SOCKET), where the server in server mode answers {"ok":true} and nothing else, so a healthy container
// also proves the way Caddy comes in. The command is read from the files that ship it and run as it is, with curl.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOCKET = "/run/dmzbot/http.sock";

/** The healthcheck's shell command in a Compose file: the CMD-SHELL line of the server's healthcheck. */
function healthcheck(text: string): string {
  const line = text.split("\n").find((row) => row.trim().startsWith('test: ["CMD-SHELL", "curl'));
  if (!line) throw new Error("no CMD-SHELL healthcheck");
  const [kind, command] = JSON.parse(line.trim().slice("test: ".length)) as [string, string];
  expect(kind).toBe("CMD-SHELL");
  return command;
}
const runs = (command: string, socket: string) => spawnSync("sh", ["-c", command.replaceAll(SOCKET, socket)], { encoding: "utf8", timeout: 20_000 }).status;

describe.runIf(process.platform !== "win32")("the Compose healthcheck, through Caddy's socket", () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-edge-health-"));
  const socket = join(folder, "http.sock");
  const other = join(folder, "other.sock");
  let server: IdentityServer;
  let stranger: Server;
  const command = healthcheck(readFileSync(join(ROOT, "deploy", "docker-compose.yml"), "utf8"));

  beforeAll(async () => {
    server = await startIdentityServer({ DMZ_TUNNEL_SOCKET: socket });
    for (const deadline = Date.now() + 20_000; !existsSync(socket);) {
      if (Date.now() > deadline) throw new Error("the server never opened its edge socket");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // Something else on a socket: it answers what the server tells its own machine, which only names DmzBot.
    stranger = createServer((_, res) => res.end('{"app":"dmzbot","pid":1}'));
    await new Promise<void>((resolve) => stranger.listen(other, resolve));
  }, 120_000);
  afterAll(async () => {
    await server?.stop();
    await new Promise((resolve) => stranger?.close(resolve));
    rmSync(folder, { recursive: true, force: true });
  });

  it("asks through the edge socket, and the installer's compose.yaml asks the same", () => {
    expect(command).toContain(`--unix-socket ${SOCKET}`);
    expect(healthcheck(readFileSync(join(ROOT, "deploy", "install.sh"), "utf8"))).toBe(command);
  });

  it("update.sh asks the same way: its question passes on the server, and fails elsewhere", () => {
    const text = readFileSync(join(ROOT, "deploy", "update.sh"), "utf8");
    const line = text.split("\n").find((row) => row.includes("answers() {") && row.includes("--unix-socket"));
    const [, inside, check] = line?.match(/sh -c '([^']*)' 2>\/dev\/null \| (grep [^;]*);/) ?? [];
    expect(inside && check, line).toBeTruthy();
    const asks = (at: string) => spawnSync("sh", ["-c", `sh -c "$INSIDE" | ${check}`], { encoding: "utf8", timeout: 20_000, env: { ...process.env, INSIDE: inside!, DMZ_TUNNEL_SOCKET: at } }).status;
    expect(asks(socket)).toBe(0);
    expect(asks(other)).not.toBe(0);
    expect(asks(join(folder, "missing.sock"))).not.toBe(0);
  });

  it("passes on the server in server mode, and fails on any other answer or no socket", () => {
    expect(runs(command, socket)).toBe(0);
    expect(runs(command, other)).not.toBe(0);
    expect(runs(command, join(folder, "missing.sock"))).not.toBe(0);
  });
});
