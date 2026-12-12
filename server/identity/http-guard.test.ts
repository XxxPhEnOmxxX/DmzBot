// Server mode's headers are a default: the handlers that serve what people sent keep their own stricter ones. Each case
// runs the real handler behind the headers, over HTTP.
import { closeSync, mkdtempSync, openSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { json } from "../harness/http.ts";
import { createPageFiles } from "../page-files.ts";
import { servedFileHeaders } from "../places/place-proxy.ts";
import { createChatAppRoutes } from "../routes/chat-apps.ts";
import { createCloudSyncRoutes } from "../routes/cloud-sync.ts";
import type { RouteHandler } from "../routes/pass.ts";
import { createTeamFilesRoutes } from "../routes/team-files.ts";
import { serveStatic } from "../static-files.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createThemeRoutes } from "../themes/routes.ts";
import { applyIdentityHeaders } from "./http-guard.ts";

const SPEC_CSP = "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'";

let dir = "";
let server: Server;
let base = "";

/** A route run with the context index.ts gives it. */
const route = (handler: RouteHandler, req: IncomingMessage, res: ServerResponse, url: URL) =>
  handler({
    req, res, url, path: url.pathname, method: req.method!, json,
    auth: { kind: "session", scopes: ["admin", "client"], session: { id: "s" } },
    readBody: async () => ({}),
  } as unknown as Parameters<RouteHandler>[0]);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "dmz-identity-headers-"));
  const sent = join(dir, "sent.html");
  writeFileSync(sent, "<script>parent.location</script>");
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>app</title>");
  const cloudSync = createCloudSyncRoutes({
    dataDir: dir, cloudHome: () => true,
    lent: { stagedFile: () => ({ file: sent, size: 32, sha256: "0" }) } as never,
  });
  const teamFiles = createTeamFilesRoutes({
    files: { open: () => ({ name: "page.html", size: 32, fd: openSync(sent, "r") }), stream: (fd: number) => { closeSync(fd); return Readable.from(["x".repeat(32)]); } } as never,
    actor: () => ({ person: "p", admin: true }), personName: () => undefined, botName: () => undefined,
  });
  const chatApps = createChatAppRoutes({
    store: { botByThread: () => ({}), messagesFor: () => [{ id: "m", kind: "app", app: {} }] } as never,
    apps: { publishablePage: () => ({ ok: true, title: "page", files: [{ data: Buffer.from("<p>hi</p>") }] }) } as never,
  });
  const themes = createThemeRoutes({
    store: { asset: () => ({ bytes: 32, mtimeMs: 1, type: "image/svg+xml", path: sent }) } as never,
    person: () => "p", changed: () => {},
  });
  const pageFiles = createPageFiles({ docs: {} as never });

  server = createServer((req, res) => {
    const url = new URL(req.url!, "http://localhost");
    const path = url.pathname;
    applyIdentityHeaders(res, path);
    if (path.startsWith("/api/sync/")) return void route(cloudSync, req, res, url);
    if (path.startsWith("/api/team-files/")) return void route(teamFiles, req, res, url);
    if (path.startsWith("/api/threads/")) return void route(chatApps, req, res, url);
    if (path.startsWith("/api/theme-assets/")) return void route(themes, req, res, url);
    if (pageFiles.serve(req, res, path, req.method!)) return;
    // place-proxy writes these headers on what it relays (place-proxy.ts).
    if (path === "/place") return void res.writeHead(200, servedFileHeaders({ headers: new Headers({ "content-type": "text/html" }) })).end();
    if (path === "/api/identity/own") return void res.writeHead(200, { "cache-control": "public", "x-content-type-options": "none" }).end();
    if (path === "/api/plain") return json(res, 200, {});
    if (!serveStatic(res, path, dir, req)) res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server?.close();
  await removeTempDir(dir);
});

const headersOf = async (path: string) => {
  const response = await fetch(base + path);
  await response.arrayBuffer();
  return { status: response.status, headers: Object.fromEntries(response.headers) };
};

describe("the headers of server mode", () => {
  it.each([
    ["cloud-sync", "/api/sync/folders/f/staged/00000000-0000-0000-0000-000000000000", "sandbox"],
    ["team-files", "/api/team-files/file?path=page.html", "sandbox; default-src 'none'"],
    ["chat-apps", "/api/threads/t/messages/m/app/download", "sandbox"],
    ["place-proxy", "/place", "sandbox; default-src 'none'"],
    ["themes", "/api/theme-assets/mine/logo.svg", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox"],
    ["page-files", "/api/page-files/unknown/index.html", "sandbox allow-scripts; default-src 'none'"],
  ])("leave the sandbox of %s as it is", async (_name, path, policy) => {
    const { headers } = await headersOf(path);
    expect(headers["content-security-policy"]).toBe(policy);
    expect(headers["x-content-type-options"]).toBe("nosniff");
  });

  it("leave a handler's no-referrer as it is", async () => {
    expect((await headersOf("/api/page-files/unknown/index.html")).headers["referrer-policy"]).toBe("no-referrer");
  });

  it("are the policies of the app's own pages and of every answer that sets none", async () => {
    for (const path of ["/", "/api/plain"]) {
      const { status, headers } = await headersOf(path);
      expect([path, status]).toEqual([path, 200]);
      expect(headers).toMatchObject({ "content-security-policy": SPEC_CSP, "referrer-policy": "same-origin", "x-content-type-options": "nosniff" });
    }
  });

  it("never let a handler sniff, or cache an identity answer", async () => {
    const { headers } = await headersOf("/api/identity/own");
    expect(headers).toMatchObject({ "cache-control": "no-store", "x-content-type-options": "nosniff" });
  });
});
