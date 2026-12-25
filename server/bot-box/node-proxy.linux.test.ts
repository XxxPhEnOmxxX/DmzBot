// A bot's own Node script in a real box: fetch and https.get leave through the egress gate, a refused site stays refused
// and loopback stays in the box. The script is run by a shell, as a bot's command is, with no engine named.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { BOX_BRIDGE_SCRIPT, BOX_BROKER_PORT, BOX_EGRESS_PORT, BoxRunner, defaultCodeRoots, writeSeccompFile } from "./box.ts";
import { openCredentialBroker } from "./broker.ts";
import { detectBox } from "./detect.ts";
import { openBoxEgressGate } from "./egress-gate.ts";

const detection = detectBox({ env: { ...process.env, DMZ_BOT_BOX: "1" } });

const SCRIPT = `
import http from "node:http";
import https from "node:https";
const [plain, secure, refusedPlain, refusedSecure] = process.argv.slice(2);
const out = {};
const tell = async (name, work) => { try { out[name] = await work(); } catch (error) { out[name] = "error " + (error.cause?.code ?? error.code ?? error.message); } };
const read = async (url) => { const response = await fetch(url); return response.status + " " + await response.text(); };
const get = (url) => new Promise((resolve, reject) => {
  https.get(url, (response) => { let body = ""; response.on("data", (chunk) => { body += chunk; }); response.on("end", () => resolve(response.statusCode + " " + body)); }).on("error", reject);
});
await tell("fetch", () => read(plain));
await tell("httpsGet", () => get(secure));
await tell("refusedFetch", async () => String((await fetch(refusedPlain)).status));
await tell("refusedHttpsGet", () => get(refusedSecure));
const local = http.createServer((req, res) => res.end("in the box"));
await new Promise((done) => local.listen(0, "127.0.0.1", done));
await tell("loopback", () => read("http://127.0.0.1:" + local.address().port + "/"));
local.close();
console.log(JSON.stringify(out));
`;

describe.skipIf(detection.box !== "bwrap")("a Node script in a real box (server mode)", () => {
  const cleanup: Array<() => unknown> = [];
  afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

  it("reaches the network only through the egress gate", async () => {
    const root = mkdtempSync(join(tmpdir(), "dmz-box-node-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    const home = join(root, "home"), dataDir = join(root, "data"), sockets = join(root, "sockets");
    const cwd = join(dataDir, "task-workspaces", "b1", "t1");
    for (const dir of [home, cwd, sockets, join(dataDir, "workspaces", "b1")]) mkdirSync(dir, { recursive: true });

    // A throwaway certificate for the https:// fake, in the conversation folder so the box can read it.
    const key = join(root, "key.pem"), cert = join(cwd, "cert.pem");
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-keyout", key, "-out", cert,
      "-subj", "/CN=site.example.test", "-addext", "subjectAltName=DNS:site.example.test,DNS:refused.example.test"], { stdio: "ignore" });
    const asked: string[] = [];
    const answer: RequestListener = (req, res) => { asked.push(req.url ?? ""); res.writeHead(200, { "content-type": "text/plain" }).end("from the site"); };
    const listen = async (server: Server): Promise<number> => {
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      cleanup.push(() => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }));
      return (server.address() as AddressInfo).port;
    };
    const plain = await listen(createServer(answer));
    const secure = await listen(createTlsServer({ key: readFileSync(key), cert: readFileSync(cert) }, answer));

    const broker = await openCredentialBroker({ socketPath: join(sockets, "broker.sock") });
    cleanup.push(() => broker.close());
    const targets: string[] = [], refusals: string[] = [];
    const gate = await openBoxEgressGate({
      socketPath: join(sockets, "egress.sock"),
      resolve: async () => [{ address: "127.0.0.1", family: 4 }],
      decide: async (target) => { targets.push(target.host); return target.host === "refused.example.test" ? "test-refusal" : null; },
      identify: broker.identify,
      agentNetwork: () => ({ source: { policy: () => ({ mode: "free", destinations: [] }), botAllow: () => undefined, record: () => {} }, personOf: () => null }),
      onRefusal: (target, reason) => refusals.push(`${target.host} ${reason}`),
    });
    cleanup.push(() => gate.close());

    const runner = new BoxRunner({
      bwrap: detection.tools!.bwrap,
      bridge: { socat: detection.tools!.socat, bridgeScript: BOX_BRIDGE_SCRIPT, node: process.execPath },
      setup: { dataDir, home, codeRoots: defaultCodeRoots(), engineRoots: [], bridges: [{ name: "egress", port: BOX_EGRESS_PORT, socket: gate.socketPath }] },
      denyEnv: new Set(), broker: { port: BOX_BROKER_PORT, mintForProcess: broker.mintForProcess, revoke: broker.revoke }, serverMode: true, seccompFile: writeSeccompFile(root),
    });
    writeFileSync(join(cwd, "script.mjs"), SCRIPT);
    const command = [process.execPath, "script.mjs",
      `http://site.example.test:${plain}/plain`, `https://site.example.test:${secure}/secure`,
      `http://refused.example.test:${plain}/plain`, `https://refused.example.test:${secure}/secure`].join(" ");
    const wrapped = runner.wrap({ command: "/bin/sh", args: ["-c", command], cwd, env: { PATH: "/usr/bin:/bin", HOME: home, NODE_EXTRA_CA_CERTS: cert } });
    cleanup.push(() => wrapped.release());

    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((done, fail) => {
      const child = spawn(wrapped.command, wrapped.args, { cwd, env: wrapped.env, stdio: ["ignore", "pipe", "pipe", ...wrapped.extraFds], timeout: 20_000 });
      for (const fd of wrapped.extraFds) closeSync(fd);
      let stdout = "", stderr = "";
      child.stdout!.on("data", (chunk) => { stdout += chunk; });
      child.stderr!.on("data", (chunk) => { stderr += chunk; });
      child.on("error", fail);
      child.on("close", (code) => done({ code, stdout, stderr }));
    });

    expect({ code: result.code, stderr: result.stderr }).toEqual({ code: 0, stderr: "" });
    expect(JSON.parse(result.stdout)).toEqual({
      fetch: "200 from the site",
      httpsGet: "200 from the site",
      refusedFetch: "403",
      refusedHttpsGet: expect.stringMatching(/^error /),
      loopback: "200 in the box",
    });
    expect(asked).toEqual(["/plain", "/secure"]);
    expect(refusals).toEqual(["refused.example.test test-refusal", "refused.example.test test-refusal"]);
    expect(targets).toEqual(["site.example.test", "site.example.test", "refused.example.test", "refused.example.test"]);
  }, 30_000);
});
