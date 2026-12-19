// GET /app-frame-shell on the real server in server mode: public like the bundle, with the shell's own policy rather
// than the server's default, and the app's pages as they were.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { APP_FRAME_SHELL_CSP, APP_FRAME_SHELL_HTML, APP_FRAME_SHELL_PATH } from "../shared/app-frame/shell.ts";

type Fixture = Awaited<ReturnType<typeof launchVerificationServer>>;

const PROXIED = { "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https" };

describe("the app frame's shell on a server", () => {
  const staticDir = mkdtempSync(join(tmpdir(), "dmz-shell-static-"));
  let fixture: Fixture;
  const read = async (path: string, headers: Record<string, string>) => {
    const response = await fetch(`${fixture.info.url}${path}`, { headers, signal: AbortSignal.timeout(20_000) });
    return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
  };

  beforeAll(async () => {
    writeFileSync(join(staticDir, "index.html"), "app");
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, staticDir, undefined, { serverMode: true });
  }, 120_000);
  afterAll(async () => {
    await fixture?.close();
    rmSync(staticDir, { recursive: true, force: true });
  });

  it("answers without a session, with its own policy and not the server's default", async () => {
    for (const headers of [PROXIED, {}]) {
      const shell = await read(APP_FRAME_SHELL_PATH, headers);
      expect(shell.status).toBe(200);
      expect(shell.headers).toMatchObject({
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": APP_FRAME_SHELL_CSP,
        "x-frame-options": "SAMEORIGIN",
        "referrer-policy": "no-referrer",
        "cache-control": "no-cache",
        "x-content-type-options": "nosniff",
      });
      expect(shell.headers).not.toHaveProperty("set-cookie");
      expect(shell.body).toBe(APP_FRAME_SHELL_HTML);
    }
  });

  it("leaves the app's own page as it was", async () => {
    const app = await read("/", PROXIED);
    expect(app.status).toBe(200);
    expect(app.body).toBe("app");
    expect(app.headers).toMatchObject({
      "content-security-policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      "x-frame-options": "DENY",
      "referrer-policy": "same-origin",
      "x-content-type-options": "nosniff",
    });
  });
});
