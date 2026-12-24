// git in a real box, through the box's own bridge to the egress gate (server mode): proxy-tools.test.ts is the portable
// half, without bubblewrap.
import { spawn } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { BOX_BRIDGE_SCRIPT, BOX_BROKER_PORT, BOX_EGRESS_PORT, BoxRunner, defaultCodeRoots, writeSeccompFile } from "./box.ts";
import { openCredentialBroker } from "./broker.ts";
import { detectBox } from "./detect.ts";
import { openBoxEgressGate } from "./egress-gate.ts";

const detection = detectBox({ env: { ...process.env, DMZ_BOT_BOX: "1" } });

describe.skipIf(detection.box !== "bwrap")("git in a real box (server mode)", () => {
  const cleanup: Array<() => unknown> = [];
  afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

  it("reaches a repository through the egress gate, which knows its bot", async () => {
    const root = mkdtempSync(join(tmpdir(), "dmz-box-git-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    const home = join(root, "home"), dataDir = join(root, "data"), sockets = join(root, "sockets");
    const cwd = join(dataDir, "task-workspaces", "b1", "t1");
    for (const dir of [home, cwd, sockets, join(dataDir, "workspaces", "b1")]) mkdirSync(dir, { recursive: true });

    // An empty repository, as git's dumb HTTP protocol reads one.
    const asked: string[] = [];
    const repository = createServer((req, res) => { asked.push(req.url ?? ""); res.writeHead(200, { "content-type": "text/plain" }).end(); });
    await new Promise<void>((done) => repository.listen(0, "127.0.0.1", done));
    cleanup.push(() => new Promise<void>((done) => { repository.closeAllConnections(); repository.close(() => done()); }));

    const broker = await openCredentialBroker({ socketPath: join(sockets, "broker.sock") });
    cleanup.push(() => broker.close());
    const identified: Array<string | null> = [], refusals: string[] = [];
    const gate = await openBoxEgressGate({
      socketPath: join(sockets, "egress.sock"),
      resolve: async () => [{ address: "127.0.0.1", family: 4 }], decide: async () => null,
      identify: (token) => { const identity = broker.identify(token); identified.push(identity?.botId ?? null); return identity; },
      agentNetwork: () => ({ source: { policy: () => ({ mode: "free", destinations: [] }), botAllow: () => undefined, record: () => {} }, personOf: () => null }),
      onRefusal: (_target, reason) => refusals.push(reason),
    });
    cleanup.push(() => gate.close());

    const runner = new BoxRunner({
      bwrap: detection.tools!.bwrap,
      bridge: { socat: detection.tools!.socat, bridgeScript: BOX_BRIDGE_SCRIPT, node: process.execPath },
      setup: { dataDir, home, codeRoots: defaultCodeRoots(), engineRoots: [], bridges: [{ name: "egress", port: BOX_EGRESS_PORT, socket: gate.socketPath }] },
      denyEnv: new Set(), broker: { port: BOX_BROKER_PORT, mintForProcess: broker.mintForProcess, revoke: broker.revoke }, serverMode: true, seccompFile: writeSeccompFile(root),
    });
    const url = `http://repo.example.test:${(repository.address() as AddressInfo).port}/r.git`;
    const wrapped = runner.wrap({ command: "/usr/bin/git", args: ["ls-remote", url], cwd, env: { PATH: "/usr/bin:/bin", HOME: home, GIT_TERMINAL_PROMPT: "0" } });
    cleanup.push(() => wrapped.release());

    const result = await new Promise<{ code: number | null; stderr: string }>((done, fail) => {
      const child = spawn(wrapped.command, wrapped.args, { cwd, env: wrapped.env, stdio: ["ignore", "ignore", "pipe", ...wrapped.extraFds], timeout: 20_000 });
      for (const fd of wrapped.extraFds) closeSync(fd);
      let stderr = "";
      child.stderr!.on("data", (chunk) => { stderr += chunk; });
      child.on("error", fail);
      child.on("close", (code) => done({ code, stderr }));
    });

    expect(result).toEqual({ code: 0, stderr: "" });
    expect(refusals).toEqual([]);
    expect(identified.length).toBeGreaterThan(0);
    expect(new Set(identified)).toEqual(new Set(["b1"]));
    expect(asked).toEqual(["/r.git/info/refs?service=git-upload-pack", "/r.git/HEAD"]);
  }, 30_000);
});
