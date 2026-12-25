// The public link's door on a real server in server mode (ADR 0026): someone with no session asks /p/ and is never
// handed the app, a session, or anything about the installation.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { personKeyOf } from "./person-key.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { seedIdentity } from "./testing/server-fixture.ts";

const APP = "<!doctype html><title>the app</title>";
const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";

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
});

describe("a person's public link on a server", () => {
  let server: IdentityServer;
  let port = 0, dataDir = "";
  let admin = "", ana = "", other = "", member = "";
  let adminKey = "", anaKey = "", botId = "", doomed = "";
  const threads: Record<string, string> = {};
  const PAGE = "a".repeat(32), PAGE_2 = "b".repeat(32), PAGE_3 = "c".repeat(32), PAGE_4 = "d".repeat(32);
  const addresses: string[] = [];

  const read = (path: string) => new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, headers: { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https" } }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode!, body }));
    });
    req.on("error", reject);
    req.end();
  });
  const ask = (method: string, path: string, cookie?: string, body?: unknown) => server.answer(method, path, cookie, {}, body ?? {});
  const link = (page: string, rest = "") => `/api/public-links/${page}${rest}`;
  /** Asks for a link and confirms it, returning the address. */
  const publish = async (page: string, body: unknown = {}) => {
    const asked = await ask("POST", link(page), ana, body);
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    const confirmed = await ask("POST", link(page, "/confirm"), ana, { requestId: asked.body.requestId });
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    const path = (confirmed.body.link as { path: string }).path;
    addresses.push(path.split("/")[2]!);
    return path;
  };
  const audit = () => server.database((db) => db.prepare("SELECT actor, event, target, details FROM audit WHERE event LIKE 'publiclink.%' ORDER BY seq").all() as Array<{ actor: string; event: string; target: string | null; details: string }>);
  const idOf = (email: string) => server.database((db) => String((db.prepare("SELECT id FROM people WHERE email = ?").get(email) as { id: string }).id));

  beforeAll(async () => {
    server = await startIdentityServer();
    port = Number([...server.output().matchAll(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/g)].at(-1)![1]);
    admin = server.ownerCookie();
    ana = server.cookieFor(["publish.create", "bots.create"]);
    other = server.cookieFor(["publish.create"]);
    member = server.cookieFor([]);
    anaKey = personKeyOf(idOf("person1@example.test"));
    adminKey = personKeyOf(idOf("owner@example.test"));
    const made = async (name: string) => {
      const bot = await ask("POST", "/api/bots", admin, { name });
      expect(bot.status, JSON.stringify(bot.body)).toBeLessThan(300);
      const created = (bot.body.bot ?? bot.body) as { id: string; threadId: string };
      threads[created.id] = created.threadId;
      return created.id;
    };
    botId = await made("Reports");
    doomed = await made("Doomed");
    await server.restart((data) => {
      dataDir = data;
      const pages = [[PAGE, botId], [PAGE_2, doomed], [PAGE_3, botId], [PAGE_4, botId]].map(([pageId, bot]) => {
        mkdirSync(join(data, "owner-pages", pageId!), { recursive: true });
        writeFileSync(join(data, "owner-pages", pageId!, "index.html"), `<p>approved ${pageId![0]}</p>`);
        return { pageId, url: "x", title: `Status ${pageId![0]}`, botId: bot, source: `s-${pageId![0]}`, cards: [{ threadId: threads[bot!], messageId: "m1" }], person: anaKey, visibility: "owner", createdAt: 1, updatedAt: 1 };
      });
      writeFileSync(join(data, "owner-pages.json"), JSON.stringify({ version: 1, pages }));
    });
  }, 240_000);
  afterAll(async () => { await server?.stop(); });

  it("is off until someone who manages the server turns it on", async () => {
    expect((await ask("POST", link(PAGE), ana)).status).toBe(409);
    expect((await ask("GET", "/api/server/public-links", ana)).status).toBe(403);
    expect((await ask("PUT", "/api/server/public-links/settings", ana, { enabled: true })).status).toBe(403);
    const on = await ask("PUT", "/api/server/public-links/settings", admin, { enabled: true });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(on.body).toMatchObject({ enabled: true, validity: { days: [7, 30, 90], defaultDays: 30, maxDays: null }, links: [] });
  });

  it("goes up only when its person confirms in their own browser, and is then read with no session", async () => {
    const asked = await ask("POST", link(PAGE), ana);
    expect(asked).toMatchObject({ status: 200, body: { files: [{ path: "index.html" }] } });
    const confirm = { requestId: asked.body.requestId };
    const [seeded] = seedIdentity({ dataDir, people: [{ permissions: ["publish.create"], email: "person1@example.test" }] });
    // Someone who may not publish is refused putting it up; reading and taking down answer only the page's own person.
    for (const [cookie, confirming, reading] of [[other, 404, 404], [admin, 404, 404], [member, 403, 404], [undefined, 401, 401]] as const) {
      expect((await ask("POST", link(PAGE, "/confirm"), cookie, confirm)).status).toBe(confirming);
      expect((await ask("GET", link(PAGE), cookie)).status).toBe(reading);
      expect((await ask("DELETE", link(PAGE), cookie)).status).toBe(reading);
    }
    const byToken = await server.answer("POST", link(PAGE, "/confirm"), undefined, { authorization: `Bearer ${seeded!.token}` }, confirm);
    expect(byToken.status, JSON.stringify(byToken.body)).toBe(403);
    expect(audit().filter((line) => line.event !== "publiclink.switched-on")).toEqual([]);
    const path = await publish(PAGE);
    expect(await read(path)).toEqual({ status: 200, body: "<p>approved a</p>" });
    expect((await ask("GET", link(PAGE), ana)).body.link).toMatchObject({ state: "public", path, visits: 1 });
  });

  it("shows the frozen copy to its person before confirming, at an address that writes nothing and ends with the confirmation", async () => {
    const asked = await ask("POST", link(PAGE_4), ana);
    for (const [cookie, status] of [[admin, 404], [other, 404], [undefined, 401]] as const) expect((await ask("POST", link(PAGE_4, "/preview"), cookie)).status).toBe(status);
    const before = audit().length;
    const shown = await ask("POST", link(PAGE_4, "/preview"), ana);
    expect(shown.status, JSON.stringify(shown.body)).toBe(200);
    const path = shown.body.path as string;
    expect(await read(path)).toEqual({ status: 200, body: "<p>approved d</p>" });
    expect(audit().length).toBe(before);
    expect((await ask("POST", link(PAGE_4, "/confirm"), ana, { requestId: asked.body.requestId })).status).toBe(200);
    expect((await read(path)).status).toBe(404);
    expect(server.output()).not.toContain(path.split("/")[2]);
    expect((await ask("DELETE", link(PAGE_4), ana)).status).toBe(200);
  });

  it("lists every link, with its address, only to who manages the server, who can only take it down", async () => {
    const listed = await ask("GET", "/api/server/public-links", admin);
    expect(listed.body.links).toEqual([expect.objectContaining({ pageId: PAGE, title: "Status a", botName: "Reports", state: "public", visits: 1,
      path: `/p/${addresses[0]}/` })]);
    expect((await ask("POST", link(PAGE, "/rotate"), admin)).status).toBe(404);
    expect((await ask("DELETE", `/api/server/public-links/${PAGE}`, ana)).status).toBe(403);
    expect((await ask("DELETE", `/api/server/public-links/${PAGE}`, admin)).status).toBe(200);
    expect((await read(`/p/${addresses[0]}/`)).status).toBe(404);
  });

  it("holds new links to the organization's days and ceiling, and leaves approved ones alone", async () => {
    const path = await publish(PAGE, { days: 90 });
    expect((await ask("PUT", "/api/server/public-links/settings", admin, { maxDays: 7 })).status).toBe(400);
    const set = await ask("PUT", "/api/server/public-links/settings", admin, { days: [1, 7], defaultDays: 7, maxDays: 7 });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect((await ask("POST", link(PAGE_3), ana, { days: 30 })).status).toBe(400);
    expect((await read(path)).status).toBe(200);
    expect((await ask("GET", link(PAGE), ana)).body.validity).toEqual({ days: [1, 7], defaultDays: 7, maxDays: 7 });
    await server.restart();
    expect((await ask("GET", "/api/server/public-links", admin)).body).toMatchObject({ enabled: true, validity: { days: [1, 7], defaultDays: 7, maxDays: 7 } });
    expect((await read(path)).status).toBe(200);
  });

  it("records who took a page down from the published apps, not the page's person", async () => {
    const path = await publish(PAGE_3);
    const removed = await ask("POST", "/api/published-apps/delete", admin, { id: `page-${PAGE_3}` });
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect((await read(path)).status).toBe(404);
    expect(audit().at(-1)).toMatchObject({ event: "publiclink.revoked", actor: idOf("owner@example.test") });
    expect(adminKey).not.toBe(anaKey);
  });

  it("dies with its bot", async () => {
    const path = await publish(PAGE_2);
    const deleted = await ask("DELETE", `/api/bots/${doomed}`, admin);
    expect(deleted.status, JSON.stringify(deleted.body)).toBeLessThan(300);
    expect((await read(path)).status).toBe(404);
    expect(audit().at(-1)).toMatchObject({ event: "publiclink.revoked", actor: "system" });
  });

  it("lets its person see and take down the link after losing publish.create, and nothing else", async () => {
    const path = await publish(PAGE_4);
    server.database((db) => db.prepare("DELETE FROM profile_permissions WHERE profile_id = ? AND permission = 'publish.create'").run(server.profileOf(ana)));
    expect((await ask("GET", link(PAGE_4), ana)).body.link).toMatchObject({ state: "public", path });
    for (const [method, rest] of [["POST", ""], ["POST", "/confirm"], ["POST", "/rotate"], ["PUT", "/expiry"]] as const) {
      expect((await ask(method, link(PAGE_4, rest), ana, { days: 1 })).status, `${method} ${rest}`).toBe(403);
    }
    expect((await ask("DELETE", link(PAGE_4), ana)).status).toBe(200);
    expect((await read(path)).status).toBe(404);
    expect(audit().at(-1)).toMatchObject({ event: "publiclink.revoked", actor: idOf("person1@example.test") });
  });

  it("stays up when its person is disabled, until its date or until it is taken down", async () => {
    const path = `/p/${addresses[1]}/`;
    server.database((db) => db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(idOf("person1@example.test")));
    expect((await read(path)).status).toBe(200);
    expect((await ask("POST", link(PAGE, "/rotate"), ana)).status).toBe(401);
    expect((await ask("DELETE", `/api/server/public-links/${PAGE}`, admin)).status).toBe(200);
    expect((await read(path)).status).toBe(404);
  });

  it("writes who did what in the audit, never an address or a page's content, and logs none", () => {
    const lines = audit();
    expect(lines.map((line) => line.event)).toEqual(expect.arrayContaining(["publiclink.switched-on", "publiclink.created", "publiclink.revoked", "publiclink.validity-changed"]));
    expect(JSON.parse(lines.find((line) => line.event === "publiclink.created")!.details)).toMatchObject({ bot: "Reports", page: "Status a" });
    const seen = JSON.stringify(lines) + server.output();
    expect(addresses.length).toBeGreaterThan(2);
    for (const token of addresses) expect(seen).not.toContain(token);
    expect(JSON.stringify(lines)).not.toContain("approved a");
  });
});
