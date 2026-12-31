// Only the RFB WebSocket crosses the container boundary: container-controlled JavaScript on the app's origin would reach the person's workspace.
import { createHash } from "node:crypto";
import { request, type IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import type { Duplex } from "node:stream";
import { isSameOrigin, may, type RequestAuth } from "../request-auth.ts";
import { userError, type UserErrorKey } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";
import { createUpgrades, type Upgrades } from "./upgrades.ts";

const ROUTE = /^\/api\/desktop-viewer\/(vps\/[\w-]+)(\/websockify)?$/;
const HANDSHAKE_MS = 10_000;
const RECHECK_MS = 5_000;
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/** Providers resolve a managed loopback endpoint, never a browser-supplied URL. */
export interface DesktopConnection {
  port: number;
  password: string | null;
  live?: () => boolean;
  touch?: () => void;
  /** Acquired only by WebSockets; release must not close other viewers. */
  retain?: () => () => void;
}
export interface DesktopTarget {
  key: string;
  resolve: () => Promise<DesktopConnection>;
}

export function desktopViewerUrl(target: string, threadId?: string): string {
  const params = new URLSearchParams({ target, ...(threadId ? { threadId } : {}) });
  return `/desktop-viewer#${params}`;
}

interface Viewer { socket: Socket; close: () => void; check: () => boolean; owner?: string }

export function createDesktopViewer(deps: {
  target: (id: string) => DesktopTarget | undefined;
  /** Why this desktop is not to be opened or kept open, when it is not. */
  refusal?: (id: string) => UserErrorKey | null;
  live: (auth: RequestAuth) => boolean;
  /** The server's shared upgrade gate; a viewer made without one keeps its own. */
  upgrades?: Upgrades;
  /** Tests only: shorter handshake and liveness-recheck periods than HANDSHAKE_MS and RECHECK_MS. */
  timing?: { handshakeMs?: number; recheckMs?: number };
}) {
  const upgrades = deps.upgrades ?? createUpgrades();
  const ownGate = deps.upgrades === undefined;
  upgrades.route((path) => Boolean(ROUTE.exec(path)?.[2]));
  const viewers = new Map<IncomingMessage, Viewer>();
  let stopped = false;

  const route: RouteHandler = async ({ req, res, path, method, auth, json }) => {
    const match = ROUTE.exec(path);
    if (!match) return PASS;
    res.setHeader("cache-control", "private, no-store");
    if (method !== "GET") return json(res, 405, { error: "method not allowed" });
    // Also enforced at this boundary: admin scope and same origin.
    const allowed = () => may(auth, "bots.trust");
    if (!allowed() || !isSameOrigin(req)) return json(res, 403, { error: "forbidden" });
    const target = deps.target(match[1]);
    if (!target) return json(res, 404, { error: "Desktop not found" });
    const shut = deps.refusal?.(match[1]);
    if (shut) return json(res, 409, userError(shut));
    const pending = upgrades.pending(req);
    if (pending && stopped) { pending.socket.destroy(); return; }
    let upgrade: Viewer | undefined;
    if (pending) {
      const viewer: Viewer = { socket: pending.socket, close: () => pending.socket.destroy(), check: () => deps.live(auth) && allowed() };
      if (auth.kind === "session") viewer.owner = auth.session.id;
      viewers.set(req, viewer);
      pending.socket.once("close", () => viewers.delete(req));
      upgrade = viewer;
    }
    let connection: DesktopConnection;
    try { connection = await target.resolve(); }
    catch (error) {
      const status = error && typeof error === "object" && "status" in error ? error.status : 502;
      return json(res, typeof status === "number" && status >= 400 && status < 600 ? status : 502,
        { error: "The desktop is not available. Open it again from DmzBot." });
    }
    // Inspection may outlive a closed tab or the handshake deadline.
    if (res.destroyed || upgrade?.socket.destroyed) return;
    const live = () => deps.live(auth) && allowed() && deps.target(match[1])?.key === target.key && !deps.refusal?.(match[1]) && (connection.live?.() ?? true);
    if (upgrade) upgrade.check = live;
    if (!live()) return json(res, 401, { error: "Viewer access expired" });
    if (!Number.isInteger(connection.port) || connection.port < 1 || connection.port > 65535) {
      return json(res, 409, { error: "The desktop viewer is not available." });
    }
    if (!match[2]) return json(res, 200, { password: connection.password });
    if (!upgrade || !pending) return json(res, 426, { error: "WebSocket upgrade required" });
    const key = req.headers["sec-websocket-key"];
    if (req.headers.upgrade?.toLowerCase() !== "websocket" || req.headers["sec-websocket-version"] !== "13"
      || typeof key !== "string" || !/^[A-Za-z0-9+/]{22}==$/.test(key)) {
      return json(res, 400, { error: "Invalid WebSocket handshake" });
    }
    // Fixed host and path, port from an inspected managed container. Never forward cookies, bearer tokens, query parameters or forwarded headers.
    const upstream = request({
      hostname: "127.0.0.1", port: connection.port, path: "/websockify",
      headers: { Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Key": key, "Sec-WebSocket-Version": "13" },
    });
    const { socket } = upgrade;
    let peer: Duplex | undefined;
    let recheck: ReturnType<typeof setInterval> | undefined;
    const release = connection.retain?.();
    let closed = false;
    const timeout = setTimeout(() => fail(), deps.timing?.handshakeMs ?? HANDSHAKE_MS);
    timeout.unref();
    upgrade.close = () => {
      if (closed) return;
      closed = true;
      release?.();
      clearTimeout(timeout);
      clearInterval(recheck);
      upstream.destroy();
      peer?.destroy();
      socket.destroy();
    };
    const fail = () => {
      if (closed) return;
      if (peer || socket.destroyed) { upgrade.close(); return; }
      if (!res.headersSent && !socket.destroyed) json(res, 502, { error: "Could not connect to the desktop viewer" });
      upstream.destroy();
    };
    socket.once("close", upgrade.close);
    upstream.once("error", fail);
    upstream.once("response", (answer) => { answer.resume(); fail(); });
    upstream.once("upgrade", (answer, remote, remoteHead) => {
      const accept = createHash("sha1").update(key + WS_GUID).digest("base64");
      if (!live() || socket.destroyed || answer.headers["sec-websocket-accept"] !== accept
        || answer.headers.upgrade?.toLowerCase() !== "websocket") {
        remote.destroy(); fail(); return;
      }
      clearTimeout(timeout);
      peer = remote;
      remote.once("error", upgrade.close);
      remote.once("close", upgrade.close);
      pending.release();
      res.detachSocket(socket);
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      if (remoteHead.length) socket.write(remoteHead);
      if (pending.head.length) remote.write(pending.head);
      pending.head = Buffer.alloc(0);
      socket.pipe(remote).pipe(socket);
      // A peer that vanishes without closing is found by TCP keepalive.
      socket.setKeepAlive(true, 15_000);
      connection.touch?.();
      recheck = setInterval(() => {
        if (!live()) upgrade.close();
        else connection.touch?.();
      }, deps.timing?.recheckMs ?? RECHECK_MS);
      recheck.unref();
    });
    upstream.end();
  };

  return {
    route,
    attach: upgrades.attach,
    closeForOwner: (owner: string) => {
      let closed = 0;
      for (const viewer of viewers.values()) {
        if (viewer.owner !== owner) continue;
        // A closed viewer stays listed until its socket's close event, which arrives later on Windows.
        if (viewer.socket.destroyed) continue;
        viewer.close();
        closed++;
      }
      return closed;
    },
    /** Re-evaluates live access on every open viewer and closes any that are no longer authorized. */
    recheck: () => {
      for (const viewer of viewers.values()) {
        if (!viewer.socket.destroyed && !viewer.check()) viewer.close();
      }
    },
    closeAll: () => {
      stopped = true;
      if (ownGate) upgrades.close();
      for (const viewer of viewers.values()) viewer.close();
    },
  };
}
