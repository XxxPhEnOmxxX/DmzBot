// Where turns aren't boxed, the remote MCP proxy reaches a company server itself, from a process that doesn't read the
// server's lists: it gets that server's `mcp` release, and nothing else of them, in its private settings.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";

import { setReleaseSource, type InternalAddress } from "./internal-addresses.ts";
import { mcpStdioServer, type StdioServer } from "./mcp-gate-config.ts";
import { setPostizReleaseConfig } from "./postiz/release.ts";
import { startFakeHttpMcp } from "./testing/fake-http-mcp-server.ts";

afterEach(() => { setReleaseSource(null); setPostizReleaseConfig(null); });

const entry = (port: number, use: InternalAddress["use"] = "mcp", host = "127.0.0.1"): InternalAddress =>
  ({ use, scheme: "http", host, port, addresses: ["127.0.0.1"] });

async function world() {
  const fake = await startFakeHttpMcp();
  onTestFinished(() => fake.close());
  const url = `${fake.url}/mcp`, port = Number(new URL(url).port);
  const server = { type: "http" as const, url, headers: {}, enabled: true };
  setPostizReleaseConfig(() => ({ mcpServers: { erp: server } }));
  const lists = (entries: InternalAddress[]) => setReleaseSource({ entries: () => entries, ownPort: () => false });
  return { server, port, lists };
}

/** The proxy as an engine starts it; what it answered `initialize` with. */
async function handshake(descriptor: StdioServer): Promise<{ result?: unknown; error?: unknown }> {
  const child = spawn(descriptor.command, ["--experimental-strip-types", "--no-warnings", ...(descriptor.args ?? [])], { env: { PATH: process.env.PATH, ...descriptor.env }, stdio: ["pipe", "pipe", "ignore"] });
  onTestFinished(() => void child.kill());
  const answer = new Promise<string>((done) => createInterface({ input: child.stdout! }).once("line", done));
  child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } })}\n`);
  return JSON.parse(await answer) as { result?: unknown; error?: unknown };
}

const releaseGiven = (descriptor: StdioServer): unknown => JSON.parse(descriptor.env!.DMZ_REMOTE_MCP_RELEASE ?? "null");

describe("the remote MCP proxy without a box", () => {
  it("is given the one `mcp` entry of its server, and no other list", async () => {
    const { server, port, lists } = await world();
    lists([entry(port, "apps"), entry(port, "poll"), entry(port, "browser"), entry(port + 1), entry(port, "mcp", "other.local"), entry(port)]);
    expect(releaseGiven(mcpStdioServer(server)!)).toEqual(entry(port));
  });

  it("is given none when the server has no release, or isn't the company's", async () => {
    const { server, port, lists } = await world();
    lists([entry(port, "poll")]);
    expect(releaseGiven(mcpStdioServer(server)!)).toBeNull();
    lists([entry(port)]);
    setPostizReleaseConfig(() => ({ mcpServers: {} }));
    expect(releaseGiven(mcpStdioServer(server)!)).toBeNull();
  });

  it("reaches its released server, and no server that isn't released", async () => {
    const { server, port, lists } = await world();
    lists([]);
    expect(await handshake(mcpStdioServer(server)!)).toMatchObject({ error: expect.anything() });
    lists([entry(port)]);
    expect(await handshake(mcpStdioServer(server)!)).toMatchObject({ result: expect.anything() });
  });
});
