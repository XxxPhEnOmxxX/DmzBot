// The programs a bot runs reach the box's egress gate with the environment the box gives them: the real gate on its unix
// socket, a loopback port standing in for the box's bridge to it, and a local listener standing in for the public host.
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { connect, createServer as createNetServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { BOX_BROKER_PORT, BoxRunner } from "./box.ts";
import { openCredentialBroker } from "./broker.ts";
import { openBoxEgressGate } from "./egress-gate.ts";

// A file path for a unix socket, and git on PATH: neither holds on Windows, where the box never runs.
describe.skipIf(process.platform === "win32")("a bot's programs through the box's egress gate (server mode)", () => {
  const cleanup: Array<() => unknown> = [];
  afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

  const listen = async (server: ReturnType<typeof createNetServer>) => {
    const open = new Set<Socket>();
    server.on("connection", (socket) => { open.add(socket); socket.on("error", () => {}); socket.on("close", () => open.delete(socket)); });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    cleanup.push(() => new Promise<void>((done) => { for (const socket of open) socket.destroy(); server.close(() => done()); }));
    return (server.address() as AddressInfo).port;
  };

  it("git names its process to the gate and reaches the repository", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-proxy-tools-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const asked: string[] = [];
    // An empty repository, as git's dumb HTTP protocol reads one.
    const repository = await listen(createServer((req, res) => { asked.push(req.url ?? ""); res.writeHead(200, { "content-type": "text/plain" }).end(); }));

    const broker = await openCredentialBroker({ socketPath: join(dir, "broker.sock") });
    cleanup.push(() => broker.close());
    const refusals: string[] = [];
    const gate = await openBoxEgressGate({
      socketPath: join(dir, "egress.sock"),
      resolve: async () => [{ address: "127.0.0.1", family: 4 }], decide: async () => null,
      identify: (token) => broker.identify(token),
      agentNetwork: () => ({ source: { policy: () => ({ mode: "free", destinations: [] }), botAllow: () => undefined, record: () => {} }, personOf: () => null }),
      onRefusal: (_target, reason) => refusals.push(reason),
    });
    cleanup.push(() => gate.close());
    const port = await listen(createNetServer((client) => {
      const through = connect(gate.socketPath);
      through.on("error", () => client.destroy());
      client.pipe(through).pipe(client);
    }));

    const runner = new BoxRunner({
      bwrap: "/usr/bin/bwrap", bridge: { socat: "/usr/bin/socat", bridgeScript: "/app/box-bridge.js", node: process.execPath },
      setup: { dataDir: join(dir, "data"), home: dir, codeRoots: ["/app"], engineRoots: [], bridges: [] },
      denyEnv: new Set(), broker: { port: BOX_BROKER_PORT, mintForProcess: broker.mintForProcess, revoke: broker.revoke }, serverMode: true, egressPort: port,
    });
    const wrapped = runner.wrap({ command: "/usr/bin/git", args: [], cwd: join(dir, "data", "task-workspaces", "b1", "t1"), env: { PATH: process.env.PATH, HOME: dir } });
    cleanup.push(() => wrapped.release());

    const result = await new Promise<{ code: unknown; stderr: string }>((done) => {
      execFile("git", ["ls-remote", `http://repo.example.test:${repository}/r.git`], {
        cwd: dir, timeout: 20_000,
        // Only what the box hands the process, and nothing of this machine's git configuration.
        env: { ...wrapped.env, HOME: dir, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" },
      }, (error, _stdout, stderr) => done({ code: error?.code ?? 0, stderr }));
    });

    expect(result).toEqual({ code: 0, stderr: "" });
    expect(refusals).toEqual([]);
    expect(asked).toEqual(["/r.git/info/refs?service=git-upload-pack", "/r.git/HEAD"]);
  }, 30_000);
});
