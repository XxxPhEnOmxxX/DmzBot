import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import { Socket } from "node:net";
import type { Duplex } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSessionShell } from "../identity/session-record.ts";
import { createIdentityGate, createSession, endSession, isSessionLive } from "../identity/sessions.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { resolveRequestAuth } from "../request-auth.ts";
import { json, readBody } from "../harness/http.ts";
import { createDesktopViewer, desktopViewerUrl, type DesktopConnection } from "./desktop-viewer.ts";
import { desktopViewerTargets } from "../desktop-viewer-targets.ts";

let identity: ReturnType<typeof temporaryIdentity>;
let identityGate: ReturnType<typeof createIdentityGate>;
const sessions = createSessionShell();
let viewer: ReturnType<typeof createDesktopViewer>;
let app: Server;
let desktop: Server;
let appPort: number;
let desktopPort: number;
let admin: ReturnType<typeof createSession>;
let member: ReturnType<typeof createSession>;
let seenHeaders: IncomingHttpHeaders;
let seenPath: string | undefined;
let touched: string[];
let inspection: Promise<void> | undefined;
let inspected: string[];
let now: number;
let targetLookups: number;
let handled: () => void;
/** The bots that have a VPS, and those whose viewer a join has opened. */
let vpsBots: string[];
let computerOff = new Set<string>();
let joined: Set<string>;
let connectionOf: (botId: string) => DesktopConnection;
let holds: number;
const peers = new Set<Duplex>();
const base = "/api/desktop-viewer/vps/test-bot";
const remoteHeaders = { host: "workspace.example", origin: "https://workspace.example", "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.7", "sec-fetch-site": "same-origin" };
const SESSION_COOKIE = "__Host-dmz_session";

async function listen(server: Server): Promise<number> {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as { port: number }).port;
}

/** What index.ts does when a session ends: the viewers it opened close. */
function revoke(id: string) {
  endSession(identity.db, id, "session_revoked", now);
  viewer.closeForOwner(id);
}

function headers(token = admin.token) { return { ...remoteHeaders, cookie: `${SESSION_COOKIE}=${token}` }; }

function get(path: string, extra: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: IncomingHttpHeaders; body: unknown }>((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port: appPort, path, headers: { ...headers(), ...extra } }, res => {
      let text = "";
      res.on("data", chunk => text += chunk);
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: JSON.parse(text) }));
    });
    req.once("error", reject);
    req.end();
  });
}

function open(path = `${base}/websockify`, overrides: Record<string, string> = {}, rawKey = "dGhlIHNhbXBsZSBub25jZQ==") {
  return new Promise<{ status: number; socket?: Duplex; body?: string }>((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port: appPort, path, headers: {
      ...headers(), Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Key": rawKey, "Sec-WebSocket-Version": "13", ...overrides,
    } });
    req.once("upgrade", (res, socket) => { peers.add(socket); resolve({ status: res.statusCode!, socket }); });
    req.once("response", res => {
      let body = "";
      res.on("data", chunk => body += chunk);
      res.on("end", () => resolve({ status: res.statusCode!, body }));
    });
    req.once("error", reject);
    req.end();
  });
}

beforeEach(async () => {
  identity = temporaryIdentity();
  now = Date.now();
  identityGate = createIdentityGate(identity.db, () => now);
  admin = createSession(identity.db, { person: activePerson(identity.db, "admin@example.test", "admin"), deviceId: null, verified: true }, now);
  member = createSession(identity.db, { person: activePerson(identity.db, "member@example.test", "member"), deviceId: null, verified: true }, now);
  inspected = []; touched = []; inspection = undefined; seenPath = undefined;
  targetLookups = 0; handled = () => {}; holds = 0;
  vpsBots = ["test-bot"]; computerOff = new Set(); joined = new Set(vpsBots);
  connectionOf = (botId) => ({
    port: desktopPort, password: "fixture-secret",
    retain: () => { holds++; return () => { holds--; }; },
    touch: () => touched.push(botId),
  });
  desktop = createServer((_req, res) => res.writeHead(404).end());
  desktop.on("upgrade", (req, socket) => {
    peers.add(socket);
    seenHeaders = req.headers; seenPath = req.url;
    const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    // Bytes are opaque to the proxy; echo them to check both directions.
    socket.on("data", data => socket.write(data));
    socket.on("error", () => {});
  });
  desktopPort = await listen(desktop);
  const targets = desktopViewerTargets({
    bot: (id) => ({ cloudBackend: vpsBots.includes(id) ? "vps" as const : "box" as const, connections: computerOff.has(id) ? [] : ["computer" as const] }),
    vpsConnection: (botId) => (joined.has(botId) ? connectionOf(botId) : null),
  });
  viewer = createDesktopViewer({
    refusal: targets.refusal,
    // A tenth of the real periods (10 s handshake, 5 s recheck): what closes a viewer, and when, is the same.
    timing: { handshakeMs: 1_000, recheckMs: 500 },
    target: id => {
      targetLookups++;
      const target = targets.target(id);
      return target && { key: target.key, resolve: async () => {
        inspected.push(target.key);
        await inspection;
        return target.resolve();
      } };
    },
    live: auth => auth.kind !== "session" || isSessionLive(identity.db, auth.session.id, now),
  });
  const handle = async (req: Parameters<typeof resolveRequestAuth>[0], res: Parameters<typeof json>[0]) => {
    const url = new URL(req.url!, "http://localhost");
    const gate = resolveRequestAuth(req, {
      sessions, identity: identityGate, cookieName: "test_session", url, streamPath: "/api/events",
    });
    if (!gate.auth) return json(res, gate.status, { error: gate.error });
    await viewer.route({ req, res, url, path: url.pathname, method: req.method!, auth: gate.auth, json, readBody });
    handled();
  };
  app = createServer((req, res) => void handle(req, res));
  viewer.attach(app, handle);
  appPort = await listen(app);
});

afterEach(async () => {
  viewer.closeAll();
  for (const peer of peers) peer.destroy();
  peers.clear();
  await Promise.all([app, desktop].map(server => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); })));
  identity.close();
});

it("proxies opaque bytes and keeps workspace credentials out of the computer", async () => {
  const answer = await open(`${base}/websockify?host=evil.example&token=do-not-forward`, { authorization: "Bearer workspace-secret", "sec-websocket-protocol": "binary" });
  expect(answer.status).toBe(101);
  const socket = answer.socket!;
  const echo = new Promise<Buffer>(resolve => socket.once("data", resolve));
  const bytes = Buffer.from([0, 255, 12, 13, 127]);
  socket.write(bytes);
  expect(await echo).toEqual(bytes);
  expect(seenPath).toBe("/websockify");
  expect(seenHeaders.cookie).toBeUndefined();
  expect(seenHeaders.authorization).toBeUndefined();
  expect(seenHeaders["x-forwarded-proto"]).toBeUndefined();
  expect(seenHeaders["sec-websocket-protocol"]).toBeUndefined();
  expect(touched).toContain("test-bot");
});

it("protects HTTP and upgrade requests with the existing session and scope checks", async () => {
  for (const [extra, expected] of [
    [{ cookie: "" }, 401], [{ cookie: `${SESSION_COOKIE}=${member.token}` }, 403],
    [{ origin: "https://evil.example" }, 403], [{ cookie: `${SESSION_COOKIE}=revoked` }, 401],
  ] as const) {
    expect((await open(undefined, extra)).status).toBe(expected);
    expect((await get(base, extra)).status).toBe(expected);
  }
  expect(inspected).toEqual([]);
});

it("returns fresh credentials only to admins, and only for a bot on a VPS whose viewer is open", async () => {
  const response = await get(base);
  expect(response.headers["cache-control"]).toContain("no-store");
  expect(response.body).toEqual({ password: "fixture-secret" });
  for (const path of ["/api/desktop-viewer/vps/boat-bot", "/api/desktop-viewer/local/shared", "/api/desktop-viewer/vps/127.0.0.1:22"]) {
    expect((await open(`${path}/websockify`)).status, path).toBe(404);
  }
  joined.clear();
  expect((await open()).status).toBe(409);
  expect((await get(base)).status).toBe(409);
});

it("closes an open viewer, and opens no other, once the computer is disconnected from the bot", async () => {
  const socket = (await open()).socket!;
  const closed = new Promise<void>(resolve => socket.once("close", () => resolve()));
  computerOff.add("test-bot");
  await closed;
  expect((await get(base)).body).toMatchObject({ errorKey: "serverError.computer.connectFirst" });
  expect((await get(base)).status).toBe(409);
  expect((await open()).status).toBe(409);
}, 8000);

it.each([0, 65536, 1.5])("refuses a connection on port %s", async (port) => {
  connectionOf = () => ({ port, password: null });
  expect((await open()).status).toBe(409);
});

it("rejects ordinary HTTP on the socket path and invalid WebSocket handshakes", async () => {
  expect((await get(`${base}/websockify`)).status).toBe(426);
  expect((await open(undefined, {}, "invalid")).status).toBe(400);
  expect((await open(undefined, { "sec-websocket-version": "12" })).status).toBe(400);
});

it("closes an established viewer when its paired session is revoked", async () => {
  const socket = (await open()).socket!;
  const closed = new Promise<void>(resolve => socket.once("close", () => resolve()));
  revoke(admin.id);
  await closed;
  expect((await open()).status).toBe(401);
});

it("expires an open viewer without renewing its session in the background", async () => {
  const socket = (await open()).socket!;
  const closed = new Promise<void>(resolve => socket.once("close", () => resolve()));
  now = admin.expiresAt + 1;
  await closed;
  expect((await open()).status).toBe(401);
}, 8000);

it("rechecks access after the connection is resolved", async () => {
  let inspectedDone!: () => void;
  inspection = new Promise(resolve => { inspectedDone = resolve; });
  const result = get(base);
  await expect.poll(() => inspected.length).toBe(1);
  revoke(admin.id);
  inspectedDone();
  expect((await result).status).toBe(401);
  expect(seenPath).toBeUndefined();
});

it.each(["shutdown", "revocation"])("closes a pending upgrade immediately on %s", async action => {
  let inspectedDone!: () => void;
  inspection = new Promise(resolve => { inspectedDone = resolve; });
  const accepted = once(app, "connection");
  const completed = new Promise<void>(resolve => { handled = resolve; });
  const rejected = expect(open()).rejects.toThrow();
  await expect.poll(() => inspected.length).toBe(1);
  const [socket] = await accepted;
  try {
    if (action === "shutdown") viewer.closeAll();
    else revoke(admin.id);
    await expect.poll(() => socket.destroyed, { timeout: 1000 }).toBe(true);
    await rejected;
  } finally {
    inspectedDone();
  }
  await completed;
  expect(seenPath).toBeUndefined();
  if (action === "shutdown") await expect(open()).rejects.toThrow();
});

it("closes established viewers during shutdown", async () => {
  const socket = (await open()).socket!;
  const closed = once(socket, "close");
  viewer.closeAll();
  await closed;
  await expect(open()).rejects.toThrow();
});

it("does not connect upstream after the waiting browser disconnects", async () => {
  let inspectedDone!: () => void;
  inspection = new Promise(resolve => { inspectedDone = resolve; });
  const accepted = once(app, "connection");
  const completed = new Promise<void>(resolve => { handled = resolve; });
  const req = request({ hostname: "127.0.0.1", port: appPort, path: `${base}/websockify`, headers: {
    ...headers(), Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version": "13",
  } });
  req.on("error", () => {});
  req.end();
  await expect.poll(() => inspected.length).toBe(1);
  const [serverSocket] = await accepted;
  const closed = once(serverSocket, "close");
  req.destroy();
  await closed;
  inspectedDone();
  await completed;
  expect(targetLookups).toBe(1);
  expect(seenPath).toBeUndefined();
});

it("closes viewers whose target disappears, and keeps touching active ones", async () => {
  const socket = (await open()).socket!;
  await expect.poll(() => touched.length, { timeout: 2000 }).toBeGreaterThan(1);
  const closed = new Promise<void>(resolve => socket.once("close", () => resolve()));
  vpsBots = [];
  await closed;
}, 15_000);

it("returns a bounded error when the viewer refuses an upgrade", async () => {
  desktop.removeAllListeners("upgrade");
  desktop.on("upgrade", (_req, socket) => socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n"));
  expect((await open()).status).toBe(502);
});

it("refuses forged upstream handshakes and does not forward upstream cookies", async () => {
  desktop.removeAllListeners("upgrade");
  desktop.on("upgrade", (_req, socket) => {
    peers.add(socket);
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: forged\r\nSet-Cookie: injected=true\r\n\r\n");
  });
  expect((await open()).status).toBe(502);
});

it("times out an upstream that never answers the handshake", async () => {
  desktop.removeAllListeners("upgrade");
  desktop.on("upgrade", (_req, socket) => { peers.add(socket); });
  expect((await open()).status).toBe(502);
}, 13_000);

it("builds viewer links on the app's origin, without a password", () => {
  expect(desktopViewerUrl("vps/test-bot")).toBe("/desktop-viewer#target=vps%2Ftest-bot");
  expect(desktopViewerUrl("vps/test-bot", "th-1")).toBe("/desktop-viewer#target=vps%2Ftest-bot&threadId=th-1");
});

it("releases only a viewer's own hold on the connection", async () => {
  expect((await get(base)).body).toEqual({ password: "fixture-secret" });
  expect(holds).toBe(0);
  const first = (await open()).socket!;
  const second = (await open()).socket!;
  expect(holds).toBe(2);
  first.destroy();
  await expect.poll(() => holds).toBe(1);
  expect(second.destroyed).toBe(false);
  const closed = once(second, "close");
  revoke(admin.id);
  await closed;
  expect(holds).toBe(0);
});

it("keeps a TCP keepalive on a viewer's socket, so a peer that vanishes is found", async () => {
  const keepAlive = vi.spyOn(Socket.prototype, "setKeepAlive");
  try {
    expect((await open()).status).toBe(101);
    expect(keepAlive).toHaveBeenCalledWith(true, 15_000);
  } finally {
    keepAlive.mockRestore();
  }
});

it("closes a session's viewers and no other's", async () => {
  const socket = (await open()).socket!;
  const closed = once(socket, "close");
  expect(viewer.closeForOwner("nobody")).toBe(0);
  expect(viewer.closeForOwner(admin.id)).toBe(1);
  expect(viewer.closeForOwner(admin.id)).toBe(0);
  await closed;
});
