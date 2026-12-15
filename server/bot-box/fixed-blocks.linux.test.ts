// The fixed blocks as BotBox opens its gates: the egress gate and the broker listen on unix sockets in the data folder,
// which Windows refuses at a file path, so this skips there and runs on Linux (the CI's Linux shards) and macOS. No
// bubblewrap runs here: the detection is injected, as in credential-ratchet.linux.test.ts, and a bot's own process
// inside a real box is the box self-check's ground (self-check.linux.test.ts). The portable halves are
// egress-gate.test.ts, broker-fixed-blocks.test.ts and box.test.ts.
import { createServer, request, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { BotBox } from "./box.ts";

const detect = () => ({ box: "bwrap" as const, reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } });

function connectVia(socketPath: string, target: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(socketPath, () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      if (!buffer.includes("\r\n\r\n")) return;
      socket.destroy();
      resolve(/^HTTP\/1\.1 (\d{3})/.exec(buffer)?.[1] ?? "malformed");
    });
    socket.once("error", reject);
  });
}

function call(socketPath: string, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path, method: "GET" }, (res) => {
      let text = "";
      res.on("data", (chunk) => { text += chunk; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe.skipIf(process.platform === "win32")("BotBox's gates under the fixed blocks (skipped on Windows: unix sockets at a file path)", () => {
  const dirs: string[] = [];
  const boxes: BotBox[] = [];
  let upstream: Server | undefined;
  const seen: string[] = [];
  afterEach(async () => {
    for (const box of boxes.splice(0)) await box.stop();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    if (upstream) await new Promise<void>((resolve) => upstream!.close(() => resolve()));
    upstream = undefined;
    seen.length = 0;
  });
  const temp = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-box-blocks-")); dirs.push(dir); return dir; };
  const started = async (env: Record<string, string>) => {
    const box = new BotBox();
    boxes.push(box);
    const dataDir = temp();
    await box.start({ dataDir, home: temp(), port: 8799, denyEnv: new Set(), env, log: () => {}, detect });
    return { box, egress: join(dataDir, "box", "egress.sock"), broker: box.brokerSocket()! };
  };
  const loopbackUpstream = async () => {
    upstream = createServer((req, res) => { seen.push(req.url ?? ""); res.end("upstream"); });
    await new Promise<void>((resolve) => upstream!.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(upstream.address() as { port: number }).port}/v1`;
  };

  it("server mode: the egress gate refuses the local network and the metadata service, and the broker never reaches a recorded loopback upstream", async () => {
    const { box, egress, broker } = await started({ DMZ_MODE: "server", DMZ_BOT_BOX: "required" });
    expect(await connectVia(egress, "10.0.0.5:443")).toBe("403");
    expect(await connectVia(egress, "169.254.169.254:80")).toBe("403");
    const token = box.broker()!.mintForThread({ botId: "bot-a", threadId: "t-1", grants: { "mcp-local": { upstream: await loopbackUpstream(), headers: {} } } }).token;
    expect(await call(broker, `/b/${token}/mcp-local`)).toEqual({ status: 403, body: JSON.stringify({ error: "blocked_upstream" }) });
    expect(seen).toEqual([]);
  });

  it("local mode: the broker forwards to a loopback upstream as before", async () => {
    const { box, broker } = await started({});
    const token = box.broker()!.mintForThread({ botId: "bot-a", threadId: "t-1", grants: { "mcp-local": { upstream: await loopbackUpstream(), headers: {} } } }).token;
    expect(await call(broker, `/b/${token}/mcp-local`)).toEqual({ status: 200, body: "upstream" });
    expect(seen).toEqual(["/v1"]);
  });
});
