import { createServer } from "node:http";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";

import { type InternalAddress, setReleaseSource } from "../internal-addresses.ts";
import { createPollRunner, type PollGiven } from "./poll-run.ts";

afterEach(() => setReleaseSource(null));

/** A system on this computer, which the server's own fetch never reaches unless it is released. */
async function system(answer: (url: string) => { status: number; headers?: Record<string, string> } = () => ({ status: 200 })) {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(req.url ?? "");
    const reply = answer(req.url ?? "");
    res.writeHead(reply.status, { "content-type": "application/json", ...reply.headers });
    res.end(JSON.stringify({ data: [] }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  onTestFinished(async () => { server.closeAllConnections(); await new Promise((done) => server.close(done)); });
  return { port: (server.address() as { port: number }).port, asked };
}

const release = (port: number, use: "poll" | "mcp" = "poll") => {
  const entry: InternalAddress = { use, scheme: "http", host: "127.0.0.1", port, addresses: ["127.0.0.1"] };
  setReleaseSource({ entries: () => [entry], ownPort: () => false });
};
const ask = (url: string) => createPollRunner().run(
  { kind: "http", url },
  { channel: "c1", content: {} as PollGiven["content"], items: "data", cursor: null, state: null, secret: () => null },
);

describe("a poll's call to an internal address", () => {
  it("reaches it only when it is released for polling", async () => {
    const { port, asked } = await system();
    const url = `http://127.0.0.1:${port}/orders`;
    await expect(ask(url)).rejects.toMatchObject({ why: "blocked-address" });
    release(port, "mcp");
    await expect(ask(url)).rejects.toMatchObject({ why: "blocked-address" });
    expect(asked).toEqual([]);
    release(port);
    expect(await ask(url)).toEqual({ pages: [{ data: [] }] });
    expect(asked).toEqual(["/orders"]);
  });

  it("is checked at every redirect", async () => {
    const other = await system();
    const { port, asked } = await system(() => ({ status: 302, headers: { location: `http://127.0.0.1:${other.port}/elsewhere` } }));
    release(port);
    await expect(ask(`http://127.0.0.1:${port}/orders`)).rejects.toMatchObject({ why: "blocked-address" });
    expect(asked).toEqual(["/orders"]);
    expect(other.asked).toEqual([]);
  });
});
