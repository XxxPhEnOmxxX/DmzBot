import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { APP_FRAME_SHELL_CSP, APP_FRAME_SHELL_HTML } from "../shared/app-frame/shell.ts";
import { PAGE_HEADERS, serveStatic } from "./static-files.ts";

const dir = mkdtempSync(join(tmpdir(), "dmz-static-"));
writeFileSync(join(dir, "index.html"), "app");
mkdirSync(join(dir, "assets"));
writeFileSync(join(dir, "assets", "rail-1a2b.js"), "js");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function get(path: string, staticDir: string | null = dir, headers: Record<string, string> = {}) {
  const answer: { status?: number; headers: Record<string, string | number>; body?: string } = { headers: {} };
  const res = {
    writeHead(status: number, h: Record<string, string | number>) { answer.status = status; answer.headers = h; return res; },
    end(data?: Buffer) { answer.body = data === undefined ? undefined : String(data); },
  } as unknown as ServerResponse;
  return { served: serveStatic(res, path, staticDir, { headers }), ...answer };
}

describe("serveStatic", () => {
  it("answers the app frame's shell with its own headers, with or without a bundle", () => {
    for (const staticDir of [null, dir]) {
      const shell = get("/app-frame-shell", staticDir);
      expect(shell.served).toBe(true);
      expect(shell.status).toBe(200);
      expect(shell.headers).toEqual({
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": APP_FRAME_SHELL_CSP,
        "x-frame-options": "SAMEORIGIN",
        "referrer-policy": "no-referrer",
        "cache-control": "no-cache",
        "x-content-type-options": "nosniff",
        "content-length": Buffer.byteLength(APP_FRAME_SHELL_HTML),
      });
      expect(shell.body).toBe(APP_FRAME_SHELL_HTML);
    }
  });

  it("keeps the app's own pages unframeable", () => {
    expect(get("/").headers).toMatchObject(PAGE_HEADERS);
    expect(PAGE_HEADERS).toEqual({ "content-security-policy": "frame-ancestors 'none'", "x-frame-options": "DENY", "referrer-policy": "no-referrer" });
    expect(get("/", null).served).toBe(false);
  });

  it("answers the app's paths with the app, and keeps hashed assets for good", () => {
    expect(get("/").body).toBe("app");
    expect(get("/settings").body).toBe("app");
    expect(get("/rail/more").body).toBe("app");
    expect(get("/assets/rail-1a2b.js").headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  it("returns 304 Not Modified when If-None-Match matches the current ETag, and refreshes after file updates", () => {
    const first = get("/");
    expect(first.status).toBe(200);
    const etag = String(first.headers.etag);

    const notModified = get("/", dir, { "if-none-match": etag });
    expect(notModified.served).toBe(true);
    expect(notModified.status).toBe(304);
    expect(notModified.body).toBeUndefined();
    expect(notModified.headers["cache-control"]).toBe("no-cache");

    const file = join(dir, "index.html");
    writeFileSync(file, "app-v2");
    const future = new Date(Date.now() + 5_000);
    utimesSync(file, future, future);

    const updated = get("/", dir, { "if-none-match": etag });
    expect(updated.status).toBe(200);
    expect(updated.body).toBe("app-v2");
    expect(updated.headers.etag).not.toBe(etag);
  });
});
