// The public link's door on a real server in server mode (ADR 0026): someone with no session asks /p/ and is never
// handed the app, a session, or anything about the installation.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const APP = "<!doctype html><title>the app</title>";
const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const PAGE = "a".repeat(32), PERSON = "p_anaanaanaanaanaanaanaa";

describe("a public link on a server", () => {
  let server: IdentityServer;
  let port = 0;
  const bundle = mkdtempSync(join(tmpdir(), "dmz-public-static-"));

  const ask = (path: string, method = "GET", headers: Record<string, string> = {}) => new Promise<{ status: number; headers: IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", ...headers } }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });

  beforeAll(async () => {
    writeFileSync(join(bundle, "index.html"), APP);
    server = await startIdentityServer({ DMZ_STATIC_DIR: bundle });
    port = Number([...server.output().matchAll(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/g)].at(-1)![1]);
  }, 180_000);
  afterAll(async () => {
    await server?.stop();
    rmSync(bundle, { recursive: true, force: true });
  });

  it("answers an unknown address with a plain not found, never the app", async () => {
    expect((await ask("/settings")).body).toBe(APP);
    for (const path of ["/p", "/p/", `/p/${TOKEN}`, `/p/${TOKEN}/`, `/p/${TOKEN}/index.html`]) {
      const answered = await ask(path);
      expect(answered, path).toMatchObject({ status: 404, body: "Not found." });
      expect(answered.headers).not.toHaveProperty("set-cookie");
    }
  });

  it("reads only", async () => {
    expect((await ask(`/p/${TOKEN}/`, "POST", { "content-type": "application/json" })).status).toBe(405);
  });

  it("gives a signed-in visitor the same answer, and sets nothing", async () => {
    const answered = await ask(`/p/${TOKEN}/`, "GET", { cookie: server.ownerCookie() });
    expect(answered).toMatchObject({ status: 404, body: "Not found." });
    expect(answered.headers).not.toHaveProperty("set-cookie");
  });

  it("gives no other route the link's open cross-origin header", async () => {
    for (const path of ["/api/health", "/api/brand", "/settings", "/.well-known/dmzbot/environment"]) {
      expect((await ask(path)).headers, path).not.toHaveProperty("access-control-allow-origin");
    }
  });

  // ATIVAR NA F3: o servidor ainda não tem a chave da organização, então nenhum link responde. Com a chave em
  // server/config.ts, ligue-a aqui (no lugar do comentário) e troque it.skip por it.
  it.skip("reads the approved copy without a session", async () => {
    await server.restart((data) => {
      // The switch for public links goes on here (F3).
      mkdirSync(join(data, "public-pages", PAGE), { recursive: true });
      writeFileSync(join(data, "public-pages", PAGE, "index.html"), "<p>approved</p>");
      writeFileSync(join(data, "owner-pages.json"), JSON.stringify({ version: 1, pages: [{ pageId: PAGE, url: "x", title: "T", botId: "bot-1", source: "s", cards: [], person: PERSON, visibility: "owner", createdAt: 1, updatedAt: 1 }] }));
      writeFileSync(join(data, "public-links.json"), JSON.stringify({ version: 1, links: [{ pageId: PAGE, botId: "bot-1", person: PERSON,
        link: { title: "T", live: false, files: ["index.html"], token: TOKEN, expiresAt: null, approvedBy: PERSON, visits: 0 } }] }));
    });
    expect(await ask(`/p/${TOKEN}/`)).toMatchObject({ status: 200, body: "<p>approved</p>" });
  }, 180_000);
});
