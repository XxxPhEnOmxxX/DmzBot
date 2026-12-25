import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, request, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_MAX_BYTES, PAGE_MAX_FILES, type PublishedPageCard } from "../../shared/published-page.ts";
import { createPublicLinks, usableValidity, type PublicLinkEvent } from "./public-links.ts";
import { createPublishedPages } from "./service.ts";

const ANA = "person:ana", BIA = "person:bia";
const DAY = 24 * 60 * 60_000;
let dir: string, work: string, data: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-public-"));
  work = join(dir, "work");
  data = join(dir, "data");
  mkdirSync(work, { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function write(folder: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(work, folder, path, ".."), { recursive: true });
    writeFileSync(join(work, folder, path), text);
  }
}

async function setup(options: { live?: boolean } = {}) {
  const state = { on: true, publishers: new Set([ANA]), now: Date.now(),
    validity: { days: [7, 30, 90], defaultDays: 30 as number | null, maxDays: null as number | null } };
  const events: PublicLinkEvent[] = [];
  const pages = createPublishedPages({
    dataDir: data, patch: () => {},
    publicLinks: { enabled: () => state.on, mayPublish: (person) => state.publishers.has(person), validity: () => state.validity, events: (event) => void events.push(event), now: () => state.now },
  });
  write("site", { "index.html": "<p>v1</p>", "data/a.csv": "a\n1\n" });
  const publish = (person = ANA, path = "site") => pages.publisher.publish({ botId: "bot-1", threadId: "thread-1", path, title: "Status", person, roots: [work], post: () => "m1",
    renewPublic: true, ...(options.live ? { live: true } : {}) });
  await publish();
  const pageId = pages.store.list()[0]!.pageId;
  const links = pages.publicLinks;
  const approve = (days: number | null = 30, live = false) => {
    const requested = links.request(pageId, ANA, { days, live });
    if (!requested.ok) throw new Error(`request refused: ${requested.reason}`);
    const approved = links.approve(pageId, ANA, requested.requestId);
    if (!approved.ok) throw new Error(`approve refused: ${approved.reason}`);
    return approved.link.path!.split("/")[2]!;
  };
  const read = (token: string, path = "") => links.resolve(token)?.read(path)?.toString() ?? null;
  return { pages, links, pageId, publish, approve, read, state, events };
}

describe("a public link", () => {
  it("publishes new pages for their person alone, and nothing is public before a person confirms", async () => {
    const f = await setup();
    expect(f.pages.store.list()[0]).toMatchObject({ visibility: "owner", person: ANA });
    const requested = f.links.request(f.pageId, ANA, {});
    expect(requested).toMatchObject({ ok: true, files: [{ path: "data/a.csv", bytes: 4 }, { path: "index.html", bytes: 9 }] });
    expect(f.links.status(f.pageId)).toMatchObject({ state: "pending", title: "Status", pending: { days: 30, live: false } });
    expect(f.links.status(f.pageId)).not.toHaveProperty("path");
  });

  it("serves the version that was confirmed, read only, at an address of 128 bits", async () => {
    const f = await setup();
    const token = f.approve();
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(f.links.status(f.pageId)).toMatchObject({ state: "public", path: `/p/${token}/`, approvedBy: ANA, expiresAt: f.state.now + 30 * DAY });
    expect(f.read(token)).toBe("<p>v1</p>");
    expect(f.read(token, "data/a.csv")).toBe("a\n1\n");
    expect(f.events).toEqual([{ action: "created", pageId: f.pageId, botId: "bot-1", person: ANA, title: "Status" }]);
  });

  it("does not change when the page changes, not even between the request and the confirmation", async () => {
    const f = await setup();
    const requested = f.links.request(f.pageId, ANA, {});
    write("site", { "index.html": "<p>unseen</p>" });
    await f.publish();
    const approved = f.links.approve(f.pageId, ANA, requested.ok ? requested.requestId : "");
    const token = approved.ok ? approved.link.path!.split("/")[2]! : "";
    expect(f.read(token)).toBe("<p>v1</p>");
    write("site", { "index.html": "<p>later</p>" });
    await f.publish();
    expect(f.read(token)).toBe("<p>v1</p>");
    // A new confirmation moves the same address to the new version.
    expect(f.approve()).toBe(token);
    expect(f.read(token)).toBe("<p>later</p>");
    expect(f.events.map((event) => event.action)).toEqual(["created", "updated"]);
  });

  it("refuses to confirm a request that another one replaced", async () => {
    const f = await setup();
    const first = f.links.request(f.pageId, ANA, {});
    write("site", { "index.html": "<p>swapped</p>" });
    await f.publish();
    f.links.request(f.pageId, ANA, {});
    expect(f.links.approve(f.pageId, ANA, first.ok ? first.requestId : "")).toEqual({ ok: false, reason: "nothing-pending" });
    expect(f.links.status(f.pageId)?.state).toBe("pending");
  });

  it("has no way to be confirmed without the page's own person, allowed to publish, with links on", async () => {
    const f = await setup();
    const requested = f.links.request(f.pageId, ANA, {});
    const id = requested.ok ? requested.requestId : "";
    for (const person of [undefined, "", BIA]) expect(f.links.approve(f.pageId, person, id)).toMatchObject({ ok: false });
    f.state.publishers.delete(ANA);
    expect(f.links.approve(f.pageId, ANA, id)).toEqual({ ok: false, reason: "not-allowed" });
    f.state.publishers.add(ANA);
    f.state.on = false;
    expect(f.links.approve(f.pageId, ANA, id)).toEqual({ ok: false, reason: "off" });
    expect(f.links.request(f.pageId, ANA, {})).toEqual({ ok: false, reason: "off" });
    f.state.on = true;
    expect(f.links.request(f.pageId, BIA, {})).toEqual({ ok: false, reason: "not-found" });
    expect(f.links.request(f.pageId, undefined, {})).toEqual({ ok: false, reason: "not-found" });
    expect(f.links.status(f.pageId)).not.toHaveProperty("path");
    expect(f.links.list().every((link) => link.state === "pending")).toBe(true);
    expect(f.events).toEqual([]);
  });

  it("is closed unless the server says otherwise", async () => {
    const pages = createPublishedPages({ dataDir: data, patch: () => {} });
    write("site", { "index.html": "<p>x</p>" });
    await pages.publisher.publish({ botId: "bot-1", threadId: "thread-1", path: "site", title: "S", person: ANA, roots: [work], post: () => "m1" });
    expect(pages.publicLinks.request(pages.store.list()[0]!.pageId, ANA, {})).toEqual({ ok: false, reason: "off" });
  });

  it("refuses a validity that isn't 7, 30, 90 days or none", async () => {
    const f = await setup();
    expect(f.links.request(f.pageId, ANA, { days: 365 })).toEqual({ ok: false, reason: "days" });
    expect(f.links.request(f.pageId, ANA, { days: null })).toMatchObject({ ok: true });
  });

  it("stops at its date, and turning links off takes every one down until they are on again", async () => {
    const f = await setup();
    const token = f.approve(7);
    f.state.on = false;
    expect(f.links.resolve(token)).toBeNull();
    expect(f.links.status(f.pageId)?.state).toBe("off");
    f.state.on = true;
    expect(f.read(token)).toBe("<p>v1</p>");
    f.state.now += 7 * DAY;
    expect(f.links.resolve(token)).toBeNull();
    expect(f.links.status(f.pageId)?.state).toBe("expired");
    expect(f.links.sweepExpired()).toBe(1);
    expect(f.links.sweepExpired()).toBe(0);
    expect(f.events.at(-1)).toMatchObject({ action: "expired", person: ANA });
    // A person confirming it again gives the same address its new time.
    expect(f.approve(7)).toBe(token);
    expect(f.read(token)).toBe("<p>v1</p>");
  });

  it("lets the person lengthen or shorten it, and only they, with the permission to lengthen", async () => {
    const f = await setup();
    const token = f.approve(30);
    expect(f.links.setExpiry(f.pageId, BIA, 90)).toEqual({ ok: false, reason: "not-found" });
    f.state.publishers.delete(ANA);
    expect(f.links.setExpiry(f.pageId, ANA, 90)).toEqual({ ok: false, reason: "not-allowed" });
    expect(f.links.setExpiry(f.pageId, ANA, 7)).toMatchObject({ ok: true });
    f.state.publishers.add(ANA);
    expect(f.links.setExpiry(f.pageId, ANA, null)).toMatchObject({ ok: true });
    f.state.now += 400 * DAY;
    expect(f.read(token)).toBe("<p>v1</p>");
    expect(f.events.filter((event) => event.action === "expiry-changed")).toHaveLength(2);
  });

  it("gives a new address on demand and kills the old one", async () => {
    const f = await setup();
    const old = f.approve();
    expect(f.links.rotate(f.pageId, BIA)).toEqual({ ok: false, reason: "not-found" });
    const rotated = f.links.rotate(f.pageId, ANA);
    const next = rotated.ok ? rotated.link.path!.split("/")[2]! : "";
    expect(next).not.toBe(old);
    expect(f.links.resolve(old)).toBeNull();
    expect(f.read(next)).toBe("<p>v1</p>");
  });

  it("dies when it is taken down, when the page is unpublished and when its bot is deleted", async () => {
    const f = await setup();
    let token = f.approve();
    f.links.revoke(f.pageId);
    expect(f.links.resolve(token)).toBeNull();
    expect(f.links.status(f.pageId)).toBeNull();
    token = f.approve();
    await f.pages.publisher.unpublish({ pageId: f.pageId });
    expect(f.links.resolve(token)).toBeNull();
    expect(readdirSync(join(data, "public-pages"))).toEqual([]);
    write("other", { "index.html": "<p>o</p>" });
    await f.publish(ANA, "other");
    const other = f.pages.store.list()[0]!.pageId;
    const requested = f.links.request(other, ANA, {});
    const approved = f.links.approve(other, ANA, requested.ok ? requested.requestId : "");
    token = approved.ok ? approved.link.path!.split("/")[2]! : "";
    f.links.forgetBot("bot-1");
    // The bot went, nobody took this link down.
    expect(f.events.at(-1)).toMatchObject({ action: "revoked", person: "" });
    expect(f.links.resolve(token)).toBeNull();
    expect(f.links.list()).toEqual([]);
    expect(f.events.filter((event) => event.action === "revoked")).toHaveLength(3);
  });

  it("follows the page on its own only when approved so, and stops for good once its approver loses the permission", async () => {
    const f = await setup();
    const token = f.approve(30, true);
    const expiresAt = f.links.status(f.pageId)!.expiresAt;
    write("site", { "index.html": "<p>v2</p>" });
    f.state.now += DAY;
    await f.publish();
    expect(f.read(token)).toBe("<p>v2</p>");
    expect(f.links.status(f.pageId)!.expiresAt).toBe(expiresAt);
    f.state.publishers.delete(ANA);
    write("site", { "index.html": "<p>v3</p>" });
    await f.publish();
    expect(f.read(token)).toBe("<p>v2</p>");
    expect(f.links.status(f.pageId)).toMatchObject({ state: "public", live: false });
    // The approved copy stays up until its date or a revoke, whoever may publish now.
    f.state.publishers.delete(ANA);
    expect(f.read(token)).toBe("<p>v2</p>");
    f.state.publishers.add(ANA);
    await f.publish();
    expect(f.read(token)).toBe("<p>v2</p>");
  });

  it("never renews the public copy from a live folder's own republish, where no turn says who wrote", async () => {
    const f = await setup({ live: true });
    const token = f.approve(30, true);
    write("site", { "index.html": "<p>refreshed by itself</p>" });
    expect(await f.pages.publisher.refreshLive(Date.now() + 61_000)).toBe(1);
    expect(f.read(token)).toContain("<p>v1</p>");
    await f.publish();
    expect(f.read(token)).toContain("<p>refreshed by itself</p>");
  });

  it("renews the public copy only for a publish that says so, and the page changes either way", async () => {
    const f = await setup();
    const token = f.approve(30, true);
    write("site", { "index.html": "<p>from a routine</p>" });
    const published = await f.pages.publisher.publish({ botId: "bot-1", threadId: "thread-1", path: "site", title: "Status", person: ANA, roots: [work], post: () => "m1" });
    expect(published.status).toBe(200);
    expect(f.read(token)).toBe("<p>v1</p>");
    expect(f.links.status(f.pageId)).toMatchObject({ state: "public", live: true });
  });

  it("does not follow while links are off", async () => {
    const f = await setup();
    const token = f.approve(30, true);
    f.state.on = false;
    write("site", { "index.html": "<p>while off</p>" });
    await f.publish();
    f.state.on = true;
    expect(f.read(token)).toBe("<p>v1</p>");
  });

  it("reads only the files of the confirmed copy, whatever name is asked", async () => {
    const f = await setup();
    const token = f.approve();
    // A file that reaches the copy's folder without being part of what was confirmed.
    writeFileSync(join(data, "public-pages", f.pageId, "extra.txt"), "not confirmed");
    const found = f.links.resolve(token)!;
    for (const path of ["extra.txt", "../../public-links.json", "..%2f..%2fpublic-links.json", "%2e%2e/index.html", "data/../index.html", "/etc/passwd", "data", "data/", "a\0b", "%"]) {
      expect(found.read(path), path).toBeNull();
    }
    expect(found.read("data%2Fa.csv")).toBeNull();
    expect(found.read("data/a.csv")?.toString()).toBe("a\n1\n");
  });

  it("answers nothing for an address it never gave", async () => {
    const f = await setup();
    f.approve();
    for (const token of ["", "x", "A".repeat(22), "../".repeat(8), "A".repeat(5000)]) expect(f.links.resolve(token)).toBeNull();
  });

  it("refuses to freeze more than a page can hold", async () => {
    const f = await setup();
    const owned = join(data, "owner-pages", f.pageId);
    writeFileSync(join(owned, "big.bin"), Buffer.alloc(PAGE_MAX_BYTES + 8192));
    expect(f.links.request(f.pageId, ANA, {})).toEqual({ ok: false, reason: "limit" });
    rmSync(join(owned, "big.bin"));
    for (let n = 0; n < PAGE_MAX_FILES; n++) writeFileSync(join(owned, `f${n}.txt`), "x");
    expect(f.links.request(f.pageId, ANA, {})).toEqual({ ok: false, reason: "limit" });
  });

  it("never names the address in an event or a log, and keeps its file to the server alone", async () => {
    const logged: unknown[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args)));
    try {
      const f = await setup();
      const first = f.approve(30, true);
      write("site", { "index.html": "<p>v2</p>" });
      await f.publish();
      const rotated = f.links.rotate(f.pageId, ANA);
      const second = rotated.ok ? rotated.link.path!.split("/")[2]! : "";
      f.links.setExpiry(f.pageId, ANA, 7);
      f.state.now += 8 * DAY;
      f.links.sweepExpired();
      const refusals = [f.links.approve(f.pageId, BIA, "x"), f.links.rotate(f.pageId, BIA)];
      f.links.revoke(f.pageId);
      const seen = JSON.stringify([f.events, logged, refusals]);
      expect(seen).not.toContain(first);
      expect(seen).not.toContain(second);
      f.approve();
      expect(statSync(join(data, "public-links.json")).mode & 0o777).toBe(0o600);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("keeps links and visits across a restart", async () => {
    const f = await setup();
    const token = f.approve();
    f.links.visit(f.pageId);
    f.state.now += 1000;
    f.links.visit(f.pageId);
    const again = createPublicLinks({ dataDir: data, page: (id) => f.pages.store.get(id), files: f.pages.files,
      enabled: () => true, mayPublish: () => true, now: () => f.state.now });
    expect(again.status(f.pageId)).toMatchObject({ state: "public", visits: 2, lastVisitAt: f.state.now });
    expect(again.resolve(token)?.read("")?.toString()).toBe("<p>v1</p>");
    expect(readFileSync(join(data, "public-links.json"), "utf8")).toContain(token);
  });

  it("skips a stored entry it can't trust instead of failing every address", async () => {
    const f = await setup();
    const token = f.approve();
    const file = join(data, "public-links.json");
    const stored = JSON.parse(readFileSync(file, "utf8")) as { links: Array<{ pageId: string; link?: { token: string } }> };
    const good = stored.links[0]!;
    writeFileSync(file, JSON.stringify({ version: 1, links: [null, { pageId: "../../x" }, { ...good, pageId: "a".repeat(32), link: { ...good.link, token: "short" } }, good] }));
    const again = createPublicLinks({ dataDir: data, page: (id) => f.pages.store.get(id), files: f.pages.files, enabled: () => true, mayPublish: () => true });
    expect(again.resolve(token)?.read("")?.toString()).toBe("<p>v1</p>");
    expect(again.list()).toHaveLength(1);
  });

  it("leaves the page published when its link's copy can't be written", async () => {
    const f = await setup();
    f.approve(30, true);
    // The copies' folder is taken by a file: no new copy can be saved.
    rmSync(join(data, "public-pages"), { recursive: true });
    writeFileSync(join(data, "public-pages"), "");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      write("site", { "index.html": "<p>v2</p>" });
      expect(await f.publish()).toMatchObject({ status: 200 });
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });
});

describe("the organization's validity rules", () => {
  it("offers its own days and default, and refuses what is over the ceiling, none included", async () => {
    const f = await setup();
    f.state.validity = { days: [1, 14], defaultDays: 14, maxDays: 14 };
    expect(f.links.request(f.pageId, ANA, { days: 30 })).toEqual({ ok: false, reason: "days" });
    expect(f.links.request(f.pageId, ANA, { days: null })).toEqual({ ok: false, reason: "days" });
    expect(f.links.request(f.pageId, ANA, {})).toMatchObject({ ok: true });
    expect(f.links.status(f.pageId)?.pending).toMatchObject({ days: 14 });
  });

  it("refuses to confirm a request over a ceiling lowered meanwhile", async () => {
    const f = await setup();
    const requested = f.links.request(f.pageId, ANA, { days: 90 });
    f.state.validity = { days: [7], defaultDays: 7, maxDays: 7 };
    expect(f.links.approve(f.pageId, ANA, requested.ok ? requested.requestId : "")).toEqual({ ok: false, reason: "days" });
  });

  it("leaves an approved link as it was when the ceiling is lowered: neither longer nor taken down", async () => {
    const f = await setup();
    const token = f.approve(90);
    const expiresAt = f.links.status(f.pageId)!.expiresAt;
    f.state.validity = { days: [7], defaultDays: 7, maxDays: 7 };
    expect(f.links.status(f.pageId)).toMatchObject({ state: "public", expiresAt });
    expect(f.read(token)).toBe("<p>v1</p>");
    // The next change of its time is held to the ceiling.
    expect(f.links.setExpiry(f.pageId, ANA, 30)).toEqual({ ok: false, reason: "days" });
    expect(f.links.setExpiry(f.pageId, ANA, 7)).toMatchObject({ ok: true });
  });

  it("accepts only settings that can be honoured", () => {
    for (const good of [{ days: [7, 30], defaultDays: 30, maxDays: null }, { days: [7], defaultDays: null, maxDays: null }, { days: [1, 7], defaultDays: 7, maxDays: 7 }]) {
      expect(usableValidity(good), JSON.stringify(good)).toBe(true);
    }
    for (const bad of [{ days: [], defaultDays: null, maxDays: null }, { days: [7, 30], defaultDays: 30, maxDays: 7 }, { days: [7], defaultDays: null, maxDays: 7 },
      { days: [7], defaultDays: 30, maxDays: null }, { days: [0], defaultDays: 0, maxDays: null }, { days: [7, 7.5], defaultDays: 7, maxDays: null }]) {
      expect(usableValidity(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("the public door", () => {
  const PROXY = { host: "dmz.example.test", "x-forwarded-proto": "https" };

  /** A server that answers as index.ts hands requests over; `run` asks it for a path written exactly as given. */
  async function door<T>(f: Awaited<ReturnType<typeof setup>>, run: (ask: (path: string, options?: { method?: string; headers?: Record<string, string> }) => Promise<{ status: number; headers: IncomingHttpHeaders; body: string }>) => Promise<T>) {
    const server = createServer((req, res) => {
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      if (!f.pages.serveFile(req, res, path, req.method ?? "GET")) res.writeHead(299).end();
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    try {
      return await run((path, options = {}) => new Promise((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port, path, method: options.method ?? "GET", headers: { ...PROXY, ...options.headers } }, (res) => {
          let body = "";
          res.on("data", (chunk) => (body += chunk));
          res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body }));
        });
        req.on("error", reject);
        req.end();
      }));
    } finally {
      await new Promise((done) => server.close(done));
    }
  }
  const stripped = ({ status, headers, body }: { status: number; headers: IncomingHttpHeaders; body: string }) => {
    const { date: _date, connection: _connection, "keep-alive": _keep, ...rest } = headers;
    return { status, headers: rest, body };
  };

  it("reads the confirmed files without any session, as a sandboxed page that loads only itself", async () => {
    const f = await setup();
    const token = f.approve();
    await door(f, async (ask) => {
      const page = await ask(`/p/${token}/`);
      expect(page).toMatchObject({ status: 200, body: "<p>v1</p>" });
      const own = `https://dmz.example.test/p/${token}/`;
      const csp = String(page.headers["content-security-policy"]);
      const directives = Object.fromEntries(csp.split("; ").map((each) => [each.split(" ")[0]!, each.split(" ").slice(1)]));
      expect(directives).toEqual({
        "default-src": ["'none'"],
        "script-src": ["'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", own],
        "style-src": ["'unsafe-inline'", own],
        "font-src": ["data:", own],
        "img-src": ["data:", "blob:", own],
        "media-src": ["data:", "blob:", own],
        "connect-src": [own],
        "worker-src": ["blob:", own],
        "frame-src": ["'none'"],
        "object-src": ["'none'"],
        "base-uri": ["'none'"],
        "form-action": ["'none'"],
        "manifest-src": ["'none'"],
        "frame-ancestors": ["'none'"],
        sandbox: ["allow-scripts", "allow-downloads"],
      });
      expect(page.headers).toMatchObject({ "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY", "x-robots-tag": "noindex, nofollow",
        "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store", "access-control-allow-origin": "*" });
      for (const name of ["set-cookie", "etag", "server", "access-control-allow-credentials", "x-powered-by"]) expect(page.headers, name).not.toHaveProperty(name);
      const data = await ask(`/p/${token}/data/a.csv?x=1`);
      expect(data).toMatchObject({ status: 200, body: "a\n1\n", headers: { "content-type": "text/csv; charset=utf-8" } });
      expect(await ask(`/p/${token}/`, { method: "HEAD" })).toMatchObject({ status: 200, body: "", headers: { "content-length": "9" } });
      expect(await ask(`/p/${token}?q=1`)).toMatchObject({ status: 308, headers: { location: `${token}/?q=1`, "cache-control": "no-store" } });
    });
  });

  it("answers the same to a visitor with a session cookie as to one without, and neither reads nor sets cookies", async () => {
    const f = await setup();
    const token = f.approve();
    await door(f, async (ask) => {
      for (const path of [`/p/${token}/`, `/p/${"A".repeat(22)}/`]) {
        const plain = stripped(await ask(path));
        const signed = stripped(await ask(path, { headers: { cookie: "__Host-dmz_session=dmzs_real; dmz_owner_page=abc", authorization: "Bearer dmzt_x" } }));
        expect(signed).toEqual(plain);
        expect(plain.headers).not.toHaveProperty("set-cookie");
      }
    });
  });

  it("says the same \"not found\" for a wrong, expired, revoked, switched-off or missing file, with nothing about the server", async () => {
    const f = await setup();
    const token = f.approve(7);
    await door(f, async (ask) => {
      const wrong = stripped(await ask(`/p/${"A".repeat(22)}/`));
      expect(wrong).toMatchObject({ status: 404, body: "Not found." });
      expect(wrong.headers).toMatchObject({ "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" });
      for (const path of ["/p", "/p/", "/p/x", `/p/${"A".repeat(22)}`, `/p/${token}/missing.css`, `/p/${token}/data`]) expect(stripped(await ask(path)), path).toEqual(wrong);
      f.state.on = false;
      expect(stripped(await ask(`/p/${token}/`))).toEqual(wrong);
      expect(stripped(await ask(`/p/${token}`))).toEqual(wrong);
      f.state.on = true;
      f.state.now += 8 * DAY;
      expect(stripped(await ask(`/p/${token}/`))).toEqual(wrong);
      f.state.now -= 8 * DAY;
      f.links.revoke(f.pageId);
      expect(stripped(await ask(`/p/${token}/`))).toEqual(wrong);
    });
  });

  it("reads only, whatever the address", async () => {
    const f = await setup();
    const token = f.approve();
    await door(f, async (ask) => {
      for (const method of ["POST", "PUT", "DELETE", "PATCH", "OPTIONS"]) {
        const good = stripped(await ask(`/p/${token}/`, { method }));
        expect(good, method).toMatchObject({ status: 405, headers: { allow: "GET, HEAD" } });
        expect(stripped(await ask(`/p/${"A".repeat(22)}/`, { method }))).toEqual(good);
      }
    });
  });

  it("refuses a hostile path", async () => {
    const f = await setup();
    const token = f.approve();
    await door(f, async (ask) => {
      for (const rest of ["..%2f..%2fpublic-links.json", "%2e%2e%2fpublic-links.json", "data%2Fa.csv", "data%5Ca.csv", "%5c..%5cpublic-links.json", "%00", "data//a.csv", "%", "%ff", "../../api/health"]) {
        const answered = await ask(`/p/${token}/${rest}`);
        expect([404, 299], `${rest} -> ${answered.status}`).toContain(answered.status);
        expect(answered.body).not.toContain("token");
      }
      // The URL parser folds "..": it lands outside the link, never on another of the server's files through it.
      expect((await ask(`/p/${token}/%2e%2e/%2e%2e/public-links.json`)).status).toBe(299);
      expect((await ask(`/p/${token}/../x`)).status).toBe(404);
    });
  });

  it("leaves every other route alone", async () => {
    const f = await setup();
    f.approve();
    await door(f, async (ask) => {
      for (const path of ["/", "/api/health", "/page", "/privacy"]) {
        const answered = await ask(path);
        expect(answered.status, path).toBe(299);
        expect(answered.headers).not.toHaveProperty("access-control-allow-origin");
      }
    });
  });

  it("counts a visit for the page being opened, not for its files or its own live checks", async () => {
    const f = await setup();
    const token = f.approve();
    await door(f, async (ask) => {
      await ask(`/p/${token}/`, { headers: { "sec-fetch-dest": "document" } });
      await ask(`/p/${token}/index.html`);
      await ask(`/p/${token}/`, { headers: { "sec-fetch-dest": "empty" } });
      await ask(`/p/${token}/`, { method: "HEAD" });
      await ask(`/p/${token}/data/a.csv`);
    });
    expect(f.links.status(f.pageId)).toMatchObject({ visits: 2 });
  });
});

describe("the preview of what a person is about to confirm", () => {
  const read = (f: Awaited<ReturnType<typeof setup>>, path: string) => new Promise<{ status: number; headers: IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const server = createServer((req, res) => { if (!f.pages.serveFile(req, res, new URL(req.url ?? "/", "http://localhost").pathname, "GET")) res.writeHead(299).end(); });
    server.listen(0, "127.0.0.1", () => {
      const req = request({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, path }, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => server.close(() => resolve({ status: res.statusCode!, headers: res.headers, body })));
      });
      req.on("error", reject);
      req.end();
    });
  });
  async function asked() {
    const f = await setup();
    const requested = f.links.request(f.pageId, ANA, {});
    const requestId = requested.ok ? requested.requestId : "";
    const shown = f.links.preview(f.pageId, ANA);
    if (!shown.ok) throw new Error(`preview refused: ${shown.reason}`);
    return { f, requestId, path: shown.path };
  }

  it("serves the frozen copy, not the page as it is now, sandboxed like the public link, without a cookie or a visit", async () => {
    const { f, path } = await asked();
    write("site", { "index.html": "<p>changed since</p>" });
    await f.publish();
    const answered = await read(f, path);
    expect(answered).toMatchObject({ status: 200, body: "<p>v1</p>" });
    expect(answered.headers["content-security-policy"]).toContain("sandbox allow-scripts allow-downloads");
    expect(answered.headers).toMatchObject({ "x-frame-options": "DENY", "x-robots-tag": "noindex, nofollow", "cache-control": "no-store", "referrer-policy": "no-referrer" });
    expect(answered.headers).not.toHaveProperty("set-cookie");
    expect((await read(f, `${path}data/a.csv`)).body).toBe("a\n1\n");
    expect(f.events).toEqual([]);
    expect(f.links.status(f.pageId)).not.toHaveProperty("path");
    expect(readFileSync(join(data, "public-links.json"), "utf8")).not.toContain(path.split("/")[2]);
  });

  it("counts no visit", async () => {
    const f = await setup();
    f.approve();
    f.links.request(f.pageId, ANA, {});
    const shown = f.links.preview(f.pageId, ANA);
    await read(f, shown.ok ? shown.path : "");
    expect(f.links.status(f.pageId)).toMatchObject({ visits: 0 });
  });

  it("is gone after ten minutes", async () => {
    const { f, path } = await asked();
    f.state.now += 10 * 60_000 - 1;
    expect((await read(f, path)).status).toBe(200);
    f.state.now += 1;
    expect(await read(f, path)).toMatchObject({ status: 404, body: "Not found." });
  });

  it.each([
    ["the confirmation", (f: Awaited<ReturnType<typeof setup>>, requestId: string) => f.links.approve(f.pageId, ANA, requestId)],
    ["a refusal of the request", (f: Awaited<ReturnType<typeof setup>>) => f.links.revoke(f.pageId, ANA)],
    ["a newer request", (f: Awaited<ReturnType<typeof setup>>) => f.links.request(f.pageId, ANA, {})],
  ])("is gone after %s", async (_name, act) => {
    const { f, requestId, path } = await asked();
    act(f, requestId);
    expect((await read(f, path)).status).toBe(404);
  });

  it("does not work while the organization has public links off", async () => {
    const { f, path } = await asked();
    f.state.on = false;
    expect((await read(f, path)).status).toBe(404);
    expect(f.links.preview(f.pageId, ANA)).toEqual({ ok: false, reason: "off" });
  });

  it("is only for the page's own person, allowed to publish, with something waiting", async () => {
    const { f } = await asked();
    expect(f.links.preview(f.pageId, BIA)).toEqual({ ok: false, reason: "not-found" });
    f.state.publishers.delete(ANA);
    expect(f.links.preview(f.pageId, ANA)).toEqual({ ok: false, reason: "not-allowed" });
    f.state.publishers.add(ANA);
    f.links.revoke(f.pageId, ANA);
    expect(f.links.preview(f.pageId, ANA)).toEqual({ ok: false, reason: "nothing-pending" });
  });
});

describe("a bot asking for a public link with publish_page", () => {
  async function call(f: Awaited<ReturnType<typeof setup>>, body: Record<string, unknown>, options: { unattended?: boolean; actor?: string } = {}) {
    const sent: { status?: number; body?: { text?: string; error?: string } } = {};
    const post = vi.fn((_text: string, _card: PublishedPageCard, _bundle?: unknown) => "m2");
    await f.pages.internal({ method: "POST", path: "/api/internal/pages/publish", res: {} as never, botId: "bot-1", threadId: "thread-1", actor: options.actor ?? ANA,
      json: ((_res: unknown, status: number, answer: { text?: string; error?: string }) => { sent.status = status; sent.body = answer; }) as never,
      readBody: async () => ({ path: "other", title: "Proposal", visibility: "public", ...body }), folders: async () => ({ roots: [work] }), post,
      generation: "g", unattended: () => options.unattended === true, requireActive: () => {}, signal: new AbortController().signal });
    return { ...sent, post };
  }
  async function ready() {
    const f = await setup();
    write("other", { "index.html": "<p>proposal</p>" });
    return f;
  }
  const newPage = (f: Awaited<ReturnType<typeof setup>>) => f.pages.store.list().find((page) => page.title === "Proposal");

  it("publishes for the person, asks for the link and posts the card that confirms it, without any address", async () => {
    const f = await ready();
    const answer = await call(f, { days: 7 });
    expect(answer.status).toBe(200);
    const pageId = newPage(f)!.pageId;
    const view = f.links.status(pageId)!;
    expect(view).toMatchObject({ state: "pending", pending: { days: 7, live: false } });
    expect(answer.body!.text).toContain("waiting for the person to confirm");
    expect(answer.body!.text).not.toContain("/p/");
    // The link's own card, not the page drawn inline, so the confirmation is in sight.
    expect(answer.post).toHaveBeenCalledTimes(1);
    const [text, card, bundle] = answer.post.mock.calls[0]!;
    expect(card).toMatchObject({ state: "live", pageId, visibility: "owner", linkRequest: view.pending!.requestId });
    expect(text).toContain("waiting for your confirmation");
    expect(bundle).toBeUndefined();
    expect(newPage(f)!.cards).toEqual([{ threadId: "thread-1", messageId: "m2" }]);
    expect(f.events).toEqual([]);
  });

  it("never tells the address of a link already up", async () => {
    const f = await ready();
    await call(f, {});
    const pageId = newPage(f)!.pageId;
    const approved = f.links.approve(pageId, ANA, f.links.status(pageId)!.pending!.requestId);
    const token = approved.ok ? approved.link.path!.split("/")[2]! : "";
    const again = await call(f, { page_id: pageId });
    expect(again.status).toBe(200);
    expect(JSON.stringify([again.body, again.post.mock.calls])).not.toContain(token);
  });

  it("refuses the whole call, publishing nothing, when nobody is there to confirm", async () => {
    const f = await ready();
    const answer = await call(f, {}, { unattended: true });
    expect(answer).toMatchObject({ status: 403, body: { error: expect.stringContaining("without visibility") } });
    expect(newPage(f)).toBeUndefined();
    expect(answer.post).not.toHaveBeenCalled();
  });

  it.each([
    ["switched off", (f: Awaited<ReturnType<typeof setup>>) => { f.state.on = false; }, {}, "switched off"],
    ["without the permission", (f: Awaited<ReturnType<typeof setup>>) => { f.state.publishers.clear(); }, {}, "permission"],
    ["for days not offered", () => {}, { days: 12 }, "days"],
  ])("publishes for the person only and says why when the link is %s", async (_name, arrange, body, why) => {
    const f = await ready();
    arrange(f);
    const answer = await call(f, body);
    expect(answer.status).toBe(200);
    expect(answer.body!.text).toContain("No public link was asked for");
    expect(answer.body!.text).toContain(why);
    expect(f.links.status(newPage(f)!.pageId)).toBeNull();
    expect(answer.post.mock.calls[0]![1]).not.toHaveProperty("linkRequest");
  });
});
