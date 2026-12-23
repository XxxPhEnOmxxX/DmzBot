// The real server, with the body deadline's clock at 3 seconds instead of 55 (testing/body-deadline-clock-hooks.mjs).
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { verificationServerEnvironment } from "../scripts/control-dmz.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { proxyHeaders } from "./testing/fixture-fetch.ts";
import { freePortBlock } from "./testing/ports.ts";
import { type FixtureOwner, seedOwner } from "./testing/server-fixture.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), HOOK = join(ROOT, "server/testing/body-deadline-clock-hooks.mjs");
let home = "", data = "", output = "", port = 0, child: ChildProcess, owner: FixtureOwner;
const sockets: Socket[] = [];

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "dmz-body-deadline-"));
  data = join(home, "data");
  mkdirSync(join(data, "tmp"), { recursive: true });
  port = await freePortBlock([0, 1]);
  child = spawn(process.execPath, ["--experimental-strip-types", "--import", HOOK, join(ROOT, "server/index.ts")], {
    cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
    env: { ...verificationServerEnvironment({ ...process.env }, data, port), HOME: home, DMZ_TEST_BODY_DEADLINE_CLOCK: "1" },
  });
  for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (chunk: Buffer) => { output += chunk.toString(); });
  const healthy = () => fetch(`http://127.0.0.1:${port}/api/health`).then(({ ok }) => ok, () => false);
  while (!(await healthy())) {
    if (child.exitCode !== null) throw new Error(`server exited during boot:\n${output}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  owner = seedOwner(data, `http://127.0.0.1:${port}`);
}, 60_000);

afterAll(async () => {
  for (const socket of sockets) socket.destroy();
  if (child) await waitForExit(child, { signal: "SIGTERM" });
  if (home) await removeTempDir(home);
});

/** Sends what is given and leaves the connection as it is; what came back, and whether it was closed, `ms` later. */
async function after(ms: number, head: string[], pieces: { at: number; data: string }[]): Promise<{ text: string; closed: boolean }> {
  const seen = { text: "", closed: false }, socket = connect(port, "127.0.0.1");
  sockets.push(socket);
  socket.on("error", () => {});
  socket.on("data", (chunk) => { seen.text += chunk.toString("utf8"); });
  socket.on("close", () => { seen.closed = true; });
  socket.write([...head, "", ""].join("\r\n"));
  for (const { at, data: piece } of pieces) setTimeout(() => { if (socket.writable) socket.write(piece); }, at);
  const until = Date.now() + ms;
  while (Date.now() < until && !seen.closed) await new Promise((resolve) => setTimeout(resolve, 50));
  return seen;
}
/** As the company's reverse proxy hands a request over, with the owner's session or nobody's. */
const from = (caller: { cookie: string } | null) => Object.entries(proxyHeaders(caller)).map(([name, value]) => `${name}: ${value}`);

describe("a request to the server whose body stops arriving", () => {
  it("is ended before anyone signs in", async () => {
    const seen = await after(8_000, ["POST /api/identity/sign-in HTTP/1.1", "Content-Type: application/json", "Content-Length: 100", ...from(null)], [{ at: 0, data: "{" }]);
    expect(seen.text).toMatch(/^HTTP\/1\.1 408/);
    expect(seen.closed).toBe(true);
  });

  it("is ended as soon before anyone signs in, however large the body says it is", async () => {
    const seen = await after(14_000, ["POST /api/identity/sign-in HTTP/1.1", "Content-Type: application/json", `Content-Length: ${100 * 1024 * 1024}`, ...from(null)], [{ at: 0, data: "{" }]);
    expect(seen.closed).toBe(true);
  }, 20_000);

  it("is ended in an upload, which leaves no file behind and nothing of it in the server's output", async () => {
    const seen = await after(8_000, ["POST /api/files?name=notes.txt HTTP/1.1", "Content-Type: text/plain", "Content-Length: 100", ...from(owner.auth)], [{ at: 0, data: "half-of-the-notes" }]);
    expect(seen.text).toMatch(/^HTTP\/1\.1 408/);
    expect(readdirSync(data, { recursive: true, encoding: "utf8" }).filter((file) => /notes/.test(file))).toEqual([]);
    expect(output).not.toContain("half-of-the-notes");
  });

  it("is not ended while it arrives at the pace a slow line has, nor is a stream without a body", async () => {
    const piece = "x".repeat(128 * 1024), pieces = Array.from({ length: 16 }, (_one, at) => ({ at: at * 250, data: piece }));
    const [upload, stream] = await Promise.all([
      after(9_000, ["POST /api/files?name=slow.txt HTTP/1.1", "Connection: close", "Content-Type: text/plain", `Content-Length: ${piece.length * 16}`, ...from(owner.auth)], pieces),
      after(6_000, ["GET /api/events HTTP/1.1", ...from(owner.auth)], []),
    ]);
    expect(upload.text).toMatch(/^HTTP\/1\.1 201/);
    expect(stream.text).toMatch(/^HTTP\/1\.1 200/);
    expect(stream.closed).toBe(false);
  });
});
