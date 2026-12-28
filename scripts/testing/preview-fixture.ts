// The one Vite preview every verify-* fixture mounts: an isolated page for a
// single entry module whose /api calls reach only the disposable fake-engine
// server. vite.config.ts is inherited on purpose (react, tailwind, the @ alias)
// so the page renders exactly what the app renders; only the host, the port
// and the /api target are pinned here.
import { realpathSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { type AddressInfo, createServer as createSocketServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type ProxyOptions } from "vite";
import { removeTempDir } from "../../server/testing/cleanup.ts";
import { FIXTURE_PUBLIC_URL, fixtureFetch } from "../../server/testing/fixture-fetch.ts";
import { devProxy } from "../dev-proxy.ts";

export const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

export interface PreviewRoute {
  /** Pathname to answer (the query string is ignored); a RegExp hands its match to the handler. */
  path: string | RegExp;
  /** Restrict to one HTTP method; any method when omitted. */
  method?: string;
  handler: (req: IncomingMessage, res: ServerResponse, match: RegExpExecArray | null) => void | Promise<void>;
}

export interface PreviewOptions {
  /** Root-relative URL of the module the page loads, e.g. "/scripts/testing/x.tsx". */
  entry: string;
  /** What to compile before the page opens, when `entry` is an extra route that only leads to it. */
  compiles?: string;
  /** Pathname the isolated page is served at, e.g. "/__x.html". */
  route: string;
  title: string;
  /** Fixture-only endpoints beside the page: test pages, drift triggers, captured requests. */
  extraRoutes?: PreviewRoute[];
  /** Content of the viewport meta tag. */
  viewport?: string;
  /** Vite's log level. Its default prints port and dependency notes on stdout,
   * ahead of anything the fixture prints there. */
  logLevel?: "info" | "warn" | "error" | "silent";
  /** Set on every request the page sends the fixture, e.g. a Cloud home's edge headers and a paired device's token. */
  proxyHeaders?: Record<string, string>;
  /** The whole proxy instead, e.g. scripts/dev-proxy.ts's in front of a server-mode fixture. */
  proxy?: Record<string, ProxyOptions>;
}

export interface MountedPreview {
  previewUrl: string;
  close(): Promise<void>;
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] ?? char);

const matchRoute = (route: PreviewRoute, pathname: string, method: string | undefined) => {
  if (route.method !== undefined && route.method !== method) return undefined;
  if (typeof route.path === "string") return route.path === pathname ? { match: null } : undefined;
  const match = route.path.exec(pathname);
  return match ? { match } : undefined;
};

/** A running fixture: in server mode it carries its seeded owner's session, which a preview and `fixtureApi` go as. */
export interface PreviewFixture {
  info: { url: string };
  auth?: { cookie: string };
}

/** A port the system picks. Vite reads `port: 0` as its own default, 5173, and a page left open on an earlier preview goes
 * on calling the port it knew. */
const systemPort = (): Promise<number> => new Promise((resolve, reject) => {
  const probe = createSocketServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address() as AddressInfo;
    probe.close(() => resolve(port));
  });
});

/** Serve `entry` in an isolated page whose /api requests are proxied to `fixture`. */
export async function mountPreview(
  fixture: PreviewFixture,
  options: PreviewOptions,
): Promise<MountedPreview> {
  const { entry, route, title, extraRoutes = [], viewport = "width=device-width, initial-scale=1", logLevel, proxyHeaders } = options;
  const proxy: Record<string, ProxyOptions> = options.proxy ?? (fixture.auth ? devProxy(fixture.info.url, { publicUrl: FIXTURE_PUBLIC_URL, cookie: fixture.auth.cookie }) : {
    "/api": { ws: true, target: fixture.info.url, ...(proxyHeaders ? { headers: proxyHeaders } : {}) },
    "/.well-known/dmzbot/environment": { target: fixture.info.url, ...(proxyHeaders ? { headers: proxyHeaders } : {}) },
  });
  const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="${escapeHtml(viewport)}"><title>${escapeHtml(title)}</title></head><body><div id="root"></div><script type="module" src="${escapeHtml(entry)}"></script></body></html>`;
  const port = await systemPort();
  const cacheRoot = await mkdtemp(join(tmpdir(), "dmz-preview-vite-"));
  // The React plugin excludes node_modules from Babel transforms.
  const ui = await createServer({
    root: REPO_ROOT, cacheDir: join(cacheRoot, "node_modules", ".vite"),
    ...(logLevel ? { logLevel } : {}),
    // A worktree's node_modules may be a link to another checkout's: its files (the fonts) are served from there.
    server: { host: "127.0.0.1", port, strictPort: true, fs: { allow: [REPO_ROOT, realpathSync(join(REPO_ROOT, "node_modules"))] } },
    plugins: [{
      // Exactly this proxy: merged with vite.config.ts's, the dev session pnpm dev:seed left would reach the fixture.
      name: "isolated-preview-proxy",
      config(config) {
        config.server = { ...config.server, proxy };
      },
    }, {
      name: "isolated-preview",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const pathname = (req.url ?? "").split("?")[0]!;
          if (pathname === route) {
            void server.transformIndexHtml(route, page)
              .then((html) => { res.setHeader("content-type", "text/html"); res.end(html); })
              .catch(next);
            return;
          }
          for (const extra of extraRoutes) {
            const hit = matchRoute(extra, pathname, req.method);
            if (!hit) continue;
            void Promise.resolve().then(() => extra.handler(req, res, hit.match)).catch(next);
            return;
          }
          next();
        });
      },
    }],
  }).catch(async (error: unknown) => { await removeTempDir(cacheRoot); throw error; });
  const close = async () => {
    try { await ui.close(); }
    finally { await removeTempDir(cacheRoot); }
  };
  try {
    await ui.listen();
    // A cold Vite compiles the app on the page's first request, on a busy machine for longer than agent-browser waits for a
    // page to load: compiled here, the first open meets it ready.
    await ui.warmupRequest(options.compiles ?? entry);
    await ui.waitForRequestsIdle();
    const base = ui.resolvedUrls?.local[0];
    if (!base) throw new Error("the preview server did not report a local URL");
    return { previewUrl: new URL(route, base).href, close };
  } catch (error) {
    await close();
    throw error;
  }
}

/** The threads page, opened on this bot's conversation instead of the Studio (preview-place.ts). */
export function onChat(previewUrl: string, botId: string): string {
  const url = new URL(previewUrl);
  url.searchParams.set("chat", botId);
  return url.href;
}

/** Resolve on the first SIGINT or SIGTERM: the "print the URL and wait" ending. */
export function parkUntilSignal(): Promise<void> {
  return new Promise<void>((resolve) => {
    const settle = () => {
      process.off("SIGINT", settle);
      process.off("SIGTERM", settle);
      resolve();
    };
    process.once("SIGINT", settle);
    process.once("SIGTERM", settle);
  });
}

export interface FixtureApiOptions {
  /** Sent with every call; `origin: fixture.info.url` marks a request as the app's own. */
  headers?: Record<string, string>;
  /** Sees every call that succeeded, e.g. to record mutation evidence. */
  observe?: (call: { method: string; path: string; status: number }) => void;
}

/** JSON fetch against the fixture server; a non-2xx status throws with the body. Given a server-mode fixture, it goes
 * as that fixture's owner, through the headers its reverse proxy would set. */
export function fixtureApi(target: string | PreviewFixture, options: FixtureApiOptions = {}) {
  const fixture: PreviewFixture = typeof target === "string" ? { info: { url: target } } : target;
  return async (method: string, path: string, body?: unknown): Promise<any> => {
    const init = {
      method, headers: { "content-type": "application/json", ...options.headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    };
    const url = `${fixture.info.url}${path}`;
    const response = await (fixture.auth ? fixtureFetch(url, init, fixture.auth) : fetch(url, init));
    const result = await response.json();
    if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(result)}`);
    options.observe?.({ method, path, status: response.status });
    return result;
  };
}
