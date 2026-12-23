import { createServer, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FILE_MAX_BYTES } from "../shared/upload-limits.ts";
import { BODY_BEFORE_SIGN_IN_BYTES, BODY_DEADLINE_MS, holdBodyDeadline, MAIN_HTTP_SERVER, signedInBodyDeadline } from "./body-deadline.ts";

let server: Server | null = null;

afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

async function listen(baseMs: number, maxBytes?: number): Promise<number> {
  server = createServer((req, res) => {
    holdBodyDeadline(req, res, baseMs, maxBytes);
    let bytes = 0;
    req.on("data", (chunk: Buffer) => { bytes += chunk.length; });
    req.on("end", () => res.end(String(bytes)));
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

function send(port: number, head: string, chunks: Array<{ after: number; data: string }>): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(head);
      for (const { after, data } of chunks) setTimeout(() => socket.writable && socket.write(data), after);
    });
    let text = "";
    socket.on("data", (chunk) => {
      text += chunk.toString("utf8");
      if (/\r\n\r\n\d+$/.test(text)) socket.end();
    });
    socket.on("close", () => resolve(text));
    socket.on("error", reject);
  });
}

describe("holdBodyDeadline", () => {
  it("answers 408 and closes a request whose body stops arriving", async () => {
    const port = await listen(200);
    const answer = await send(port, "POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 10\r\n\r\nab", []);
    expect(answer).toMatch(/^HTTP\/1\.1 408 Request Timeout/);
    const [, body] = answer.split("\r\n\r\n");
    expect(JSON.parse(body!)).toEqual({ error: "The request took too long. Check the connection and try again.", errorKey: "serverError.request.bodyTimeout" });
    expect(answer).toContain(`Content-Length: ${Buffer.byteLength(body!)}`);
  });

  it("gives a large upload time in proportion to its size", async () => {
    const port = await listen(200);
    const piece = "x".repeat(64 * 1024);
    const answer = await send(port, `POST / HTTP/1.1\r\nHost: x\r\nContent-Length: ${piece.length * 4}\r\n\r\n`,
      [0, 300, 600, 900].map((after) => ({ after, data: piece })));
    expect(answer).toMatch(/^HTTP\/1\.1 200/);
    expect(answer).toMatch(/262144$/);
  });

  it.each(["Content-Length: 33554432", "Transfer-Encoding: chunked"])("gives no more time than the route's largest body needs (%s)", async (framing) => {
    const port = await listen(200, 1_024), started = Date.now();
    expect(await send(port, `POST / HTTP/1.1\r\nHost: x\r\n${framing}\r\n\r\n`, [])).toMatch(/^HTTP\/1\.1 408/);
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it("never times a request without a body", async () => {
    const port = await listen(50);
    server!.removeAllListeners("request");
    server!.on("request", (req, res) => {
      holdBodyDeadline(req, res, 50);
      setTimeout(() => res.end("late"), 300);
    });
    const answer = await send(port, "GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n", []);
    expect(answer).toMatch(/^HTTP\/1\.1 200/);
  });
});

describe("the largest upload, on the real clock's numbers", () => {
  // 100 MB in 55 s and 1 s more for every 128 KB: 855 s, so 120 KB/s is just enough.
  const LARGEST_MS = 855_000;
  function pending(declared: number) {
    const socket = { writable: true, end: vi.fn(), destroy: vi.fn() };
    const req = Object.assign(new EventEmitter(), { headers: { "content-length": String(declared) }, complete: false, socket });
    return { req, socket, held: [req, { headersSent: false }] as unknown as Parameters<typeof holdBodyDeadline> };
  }
  afterEach(() => { vi.useRealTimers(); });

  it("is let through at 120 KB/s, and cut when it is still arriving after that", () => {
    vi.useFakeTimers();
    const seconds = FILE_MAX_BYTES / (120 * 1024);
    expect(seconds * 1000).toBeLessThan(LARGEST_MS);
    const { req, socket, held } = pending(FILE_MAX_BYTES);
    holdBodyDeadline(held[0], held[1], BODY_DEADLINE_MS, BODY_BEFORE_SIGN_IN_BYTES);
    vi.advanceTimersByTime(200);
    signedInBodyDeadline(req as never);
    vi.advanceTimersByTime(seconds * 1000 - 200);
    expect(socket.end).not.toHaveBeenCalled();
    vi.advanceTimersByTime(LARGEST_MS - seconds * 1000 + 1);
    expect(socket.end).toHaveBeenCalledOnce();
    expect(MAIN_HTTP_SERVER.requestTimeout).toBeGreaterThan(LARGEST_MS);
  });

  it("has only a small body's time until its sender is known, and no timer once it is here", () => {
    vi.useFakeTimers();
    const stranger = pending(FILE_MAX_BYTES), done = pending(FILE_MAX_BYTES);
    for (const { held } of [stranger, done]) holdBodyDeadline(held[0], held[1], BODY_DEADLINE_MS, BODY_BEFORE_SIGN_IN_BYTES);
    done.req.emit("end");
    signedInBodyDeadline(done.req as never);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(63_001);
    expect(stranger.socket.end).toHaveBeenCalledOnce();
    expect(done.socket.end).not.toHaveBeenCalled();
  });
});
