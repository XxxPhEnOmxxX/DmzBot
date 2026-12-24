// Vite's proxy in front of a server-mode server: every request as the company's reverse proxy hands it over, and the
// seeded session only where the app's API is.
import { mkdtempSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfigFromFile, type ProxyOptions } from "vite";
import { describe, expect, it } from "vitest";

import { DEV_SESSION_FILE, devProxy, readDevSession } from "./dev-proxy.ts";
import { fixtureApi, mountPreview } from "./testing/preview-fixture.ts";

const TARGET = "http://127.0.0.1:8799";
const OWNER = { publicUrl: "https://dmz.example.test", cookie: "__Host-dmz_session=dmzs_owner" };

describe("the dev proxy", () => {
  it("is today's proxy without a session", () => {
    expect(devProxy(TARGET, null)).toEqual({
      "/api": { ws: true, target: TARGET },
      "/.well-known/dmzbot/environment": { target: TARGET },
      "/app-frame-shell": { target: TARGET },
      "/p/": { target: TARGET },
    });
  });

  it("rewrites host, origin, scheme and cookie on the API, its websocket included", () => {
    const api = devProxy(TARGET, OWNER)["/api"]!;
    expect(api).toMatchObject({ ws: true, target: TARGET });
    expect(api.headers).toMatchObject({
      host: "dmz.example.test", origin: "https://dmz.example.test", "x-forwarded-proto": "https", cookie: OWNER.cookie,
    });
  });

  it("never sends the cookie anywhere but the API", () => {
    const proxy = devProxy(TARGET, OWNER);
    expect(Object.keys(proxy).sort()).toEqual(["/.well-known/dmzbot/environment", "/api", "/app-frame-shell", "/p/"]);
    // A public link is read by anyone: handed over as it came, so the page's policy names the address the browser uses.
    expect(proxy["/p/"]).toEqual({ target: TARGET });
    const shell = proxy["/app-frame-shell"]!;
    expect(shell.headers).toMatchObject({ host: "dmz.example.test", origin: "https://dmz.example.test", "x-forwarded-proto": "https" });
    expect(shell.headers).not.toHaveProperty("cookie");
    const descriptor = proxy["/.well-known/dmzbot/environment"]!;
    expect(descriptor.headers).toMatchObject({ host: "dmz.example.test", origin: "https://dmz.example.test", "x-forwarded-proto": "https" });
    expect(descriptor.headers).not.toHaveProperty("cookie");
  });
});

describe("the dev session file", () => {
  const folder = () => mkdtempSync(join(tmpdir(), "dmz-dev-session-"));
  const session = {
    publicUrl: "https://dmz.example.test",
    owner: { email: "owner@acme.test", cookie: "__Host-dmz_session=dmzs_owner" },
    member: { email: "ana@acme.test", cookie: "__Host-dmz_session=dmzs_member" },
  };

  it("is absent until pnpm dev:seed writes it", () => {
    expect(readDevSession(folder(), {})).toBeNull();
  });

  it("gives the owner's session, or the person's with DMZ_DEV_AS=member", () => {
    const dir = folder();
    writeFileSync(join(dir, DEV_SESSION_FILE), JSON.stringify(session));
    expect(readDevSession(dir, {})).toEqual({ publicUrl: session.publicUrl, cookie: session.owner.cookie, email: "owner@acme.test" });
    expect(readDevSession(dir, { DMZ_DEV_AS: "member" })).toEqual({ publicUrl: session.publicUrl, cookie: session.member.cookie, email: "ana@acme.test" });
  });

  it("refuses a file it cannot use, naming the fix", () => {
    const dir = folder();
    writeFileSync(join(dir, DEV_SESSION_FILE), "{}");
    expect(() => readDevSession(dir, {})).toThrow(/pnpm dev:seed/);
    writeFileSync(join(dir, DEV_SESSION_FILE), JSON.stringify(session));
    expect(() => readDevSession(dir, { DMZ_DEV_AS: "admin" })).toThrow(/DMZ_DEV_AS/);
  });
});

describe("vite.config.ts", () => {
  /** The cookie the config's API proxy sends, loaded as Vite loads it for `command`, outside vitest. */
  const cookieFor = async (command: "build" | "serve") => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-dev-session-"));
    writeFileSync(join(dataDir, DEV_SESSION_FILE), JSON.stringify({
      publicUrl: OWNER.publicUrl,
      owner: { email: "owner@acme.test", cookie: OWNER.cookie },
      member: { email: "ana@acme.test", cookie: "__Host-dmz_session=dmzs_member" },
    }));
    const saved = { VITEST: process.env.VITEST, DMZ_DATA_DIR: process.env.DMZ_DATA_DIR };
    delete process.env.VITEST;
    process.env.DMZ_DATA_DIR = dataDir;
    try {
      const root = fileURLToPath(new URL("..", import.meta.url));
      const loaded = await loadConfigFromFile({ command, mode: command === "build" ? "production" : "development" }, join(root, "vite.config.ts"), root, "silent");
      const api = loaded!.config.server?.proxy?.["/api"] as ProxyOptions;
      return (api.headers as Record<string, string> | undefined)?.cookie ?? null;
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  };

  it("reads the dev session for vite serve only, never for a build", async () => {
    expect(await cookieFor("build")).toBeNull();
    expect(await cookieFor("serve")).toBe(OWNER.cookie);
  }, 60_000);
});

describe("a Vite page behind the dev proxy", () => {
  it("reaches the server as the session on the API, and without it at the descriptor", async () => {
    const seen = new Map<string, IncomingHttpHeaders>();
    const server = createServer((req, res) => {
      seen.set((req.url ?? "").split("?")[0]!, req.headers);
      res.setHeader("content-type", "application/json");
      res.end("{}");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const target = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const preview = await mountPreview({ info: { url: target } }, {
      entry: "/src/main.tsx", route: "/__dev-proxy.html", title: "dev proxy", logLevel: "silent", proxy: devProxy(target, OWNER),
    });
    try {
      const page = new URL(preview.previewUrl);
      const fromBrowser = { origin: page.origin, cookie: "elsewhere=1" };
      await fetch(new URL("/api/bots", page), { method: "POST", headers: fromBrowser, body: "{}" });
      await fetch(new URL("/.well-known/dmzbot/environment", page), { headers: fromBrowser });
      await fetch(new URL("/app-frame-shell", page), { headers: fromBrowser });
      expect(seen.get("/app-frame-shell")).toMatchObject({ host: "dmz.example.test", "x-forwarded-proto": "https" });
      expect(seen.get("/app-frame-shell")!.cookie ?? "").not.toContain("dmzs_owner");
      expect(seen.get("/api/bots")).toMatchObject({
        host: "dmz.example.test", origin: "https://dmz.example.test", "x-forwarded-proto": "https", cookie: OWNER.cookie,
      });
      const descriptor = seen.get("/.well-known/dmzbot/environment")!;
      expect(descriptor).toMatchObject({ host: "dmz.example.test", origin: "https://dmz.example.test", "x-forwarded-proto": "https" });
      expect(descriptor.cookie ?? "").not.toContain("dmzs_owner");
      expect([...seen.keys()].sort()).toEqual(["/.well-known/dmzbot/environment", "/api/bots", "/app-frame-shell"]);
    } finally {
      await preview.close();
      server.close();
    }
  }, 60_000);

  it("is never a fixture preview's: a preview keeps its own proxy, whatever session vite.config.ts found", async () => {
    const seen = new Map<string, IncomingHttpHeaders>();
    const server = createServer((req, res) => { seen.set((req.url ?? "").split("?")[0]!, req.headers); res.end("{}"); });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const target = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    // vite.config.ts reads the dev session only outside vitest: as a `control-dmz ui launch` does, with a session left.
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-dev-data-"));
    writeFileSync(join(dataDir, DEV_SESSION_FILE), JSON.stringify({
      publicUrl: "https://dmz.example.test", owner: { email: "o@acme.test", cookie: OWNER.cookie }, member: { email: "m@acme.test", cookie: "x=y" },
    }));
    const saved = { VITEST: process.env.VITEST, DMZ_DATA_DIR: process.env.DMZ_DATA_DIR };
    delete process.env.VITEST;
    process.env.DMZ_DATA_DIR = dataDir;
    let preview: Awaited<ReturnType<typeof mountPreview>> | undefined;
    try {
      preview = await mountPreview({ info: { url: target } }, { entry: "/src/main.tsx", route: "/__isolated.html", title: "isolated", logLevel: "silent" });
    } finally {
      process.env.VITEST = saved.VITEST;
      if (saved.DMZ_DATA_DIR === undefined) delete process.env.DMZ_DATA_DIR; else process.env.DMZ_DATA_DIR = saved.DMZ_DATA_DIR;
    }
    try {
      await fetch(new URL("/api/bots", preview.previewUrl));
      const headers = seen.get("/api/bots")!;
      expect(headers.host).not.toBe("dmz.example.test");
      expect(headers.cookie ?? "").not.toContain("dmzs_owner");
    } finally {
      await preview.close();
      server.close();
    }
  }, 60_000);
});

describe("a preview and an API of a server-mode fixture", () => {
  it("go as its seeded owner, with nothing for the script to say", async () => {
    const seen = new Map<string, IncomingHttpHeaders>();
    const server = createServer((req, res) => {
      seen.set((req.url ?? "").split("?")[0]!, req.headers);
      res.setHeader("content-type", "application/json");
      res.end("{}");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const fixture = { info: { url: `http://127.0.0.1:${(server.address() as { port: number }).port}` }, auth: { cookie: OWNER.cookie } };
    const preview = await mountPreview(fixture, { entry: "/src/main.tsx", route: "/__owner.html", title: "owner", logLevel: "silent" });
    try {
      await fetch(new URL("/api/bots", preview.previewUrl));
      await fixtureApi(fixture)("GET", "/api/config");
      for (const path of ["/api/bots", "/api/config"]) {
        expect(seen.get(path), path).toMatchObject({ host: "dmz.example.test", origin: "https://dmz.example.test", "x-forwarded-proto": "https", cookie: OWNER.cookie });
      }
    } finally {
      await preview.close();
      server.close();
    }
  }, 60_000);
});
