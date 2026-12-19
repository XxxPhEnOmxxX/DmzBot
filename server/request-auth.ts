// Loopback requests (Host and Origin both loopback) or paired sessions (bearer, cookie, stream ticket); a session swaps the loopback rule for same-origin (CSRF) and a scope check.
// Browsers never get loopback trust: a page a bot opens is a browser on this machine too.
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { normalizeClientPlatform, type SessionClientPlatform } from "../shared/session-device.ts";
import type { SessionEndCode } from "../shared/session-end.ts";

import { BOT_PROFILE_PATCH_FIELDS } from "./bot-profile.ts";
import type { Scope, SessionRecord, SessionDirectory } from "./identity/session-record.ts";
import type { ServerTextParams } from "../shared/server-text.ts";
import { userError, userErrorFields, type UserError, type UserErrorKey } from "./user-errors.ts";
import { IDENTITY_SESSION_COOKIE } from "./identity/server-mode.ts";
import { findRoute, judgeRoute } from "./identity/route-gate.ts";
import { denyRoute } from "./identity/route-refusal.ts";
import type { Principal } from "./identity/sessions.ts";
import { onParsedBody } from "./harness/http.ts";
import type { Permission } from "../shared/identity/permissions.ts";

export type RequestAuth =
  /** A bot's live turn, on the internal routes alone. Who asked for it is turnActors.turnActorOf; what it may do, mayTurn. */
  | { kind: "turn" }
  | {
    kind: "session"; session: SessionRecord; via: "bearer" | "cookie" | "ticket"; scopes: readonly Scope[];
    /** Server mode only: who is calling and what their profile gives them now. */
    principal?: Principal;
  };

/** Whether a request may do what `permission` stands for: the person's permissions, nobody else's (ADR 0010, 4 and 5). A bot's turn
 * holds none. */
export function may(auth: RequestAuth, permission: Permission): boolean {
  if (auth.kind === "session" && auth.principal) return auth.principal.permissions.has(permission);
  return false;
}

export interface RequestAuthResult {
  auth: RequestAuth | null;
  status: 401 | 403 | 404;
  error: string;
  errorKey?: UserErrorKey;
  errorParams?: ServerTextParams;
  /** Why a presented bearer or cookie no longer authenticates. Absent on every other refusal. */
  code?: SessionEndCode;
  /** Server mode: why the table in identity/route-permissions.ts refused the request, and which permission was missing. */
  refusal?: { code: "permission" | "route_undeclared" | "server_mode"; permission?: Permission };
}

const SESSION_END_KEYS = {
  session_expired: "serverError.auth.sessionExpired", session_unknown: "serverError.auth.sessionExpired",
  session_role_changed: "serverError.auth.roleChanged", session_revoked: "serverError.auth.sessionExpired",
  installation_removed: "serverError.auth.installationRemoved", team_left: "serverError.auth.teamLeft",
} as const satisfies Record<SessionEndCode, UserErrorKey>;

export function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  const value = host.trim().toLowerCase();
  if (!value) return false;

  let hostname = value;
  if (value.startsWith("[")) {
    const close = value.indexOf("]");
    if (close < 0 || (value.length > close + 1 && !/^:\d+$/.test(value.slice(close + 1)))) return false;
    hostname = value.slice(1, close);
  } else {
    const firstColon = value.indexOf(":");
    const lastColon = value.lastIndexOf(":");
    if (firstColon >= 0 && firstColon === lastColon) {
      if (!/^\d+$/.test(value.slice(firstColon + 1))) return false;
      hostname = value.slice(0, firstColon);
    }
  }

  if (hostname === "localhost" || hostname === "localhost.") return true;
  if (isIP(hostname) === 4) return hostname.startsWith("127.");
  return hostname === "::1" || hostname === "0:0:0:0:0:0:0:1";
}

/** Browsers send Sec-Fetch-Site and Sec-Fetch-Dest on every request to a loopback address and Origin on every WebSocket
 * handshake (Chrome 155 sends no Sec-Fetch-* there); a page can remove none of them. Node's fetch (undici) sends
 * Sec-Fetch-Mode alone, so it does not count; curl, the companion and the desktop app's main process send none. */
export function fromBrowser(req: IncomingMessage): boolean {
  const headers = req.headers;
  if (headers["sec-fetch-site"] !== undefined || headers["sec-fetch-dest"] !== undefined) return true;
  return headerValue(headers.upgrade)?.toLowerCase() === "websocket" && headers.origin !== undefined;
}

export const BROWSER_SIGN_IN = userError("serverError.auth.browserNotSignedIn").error;

export function isAllowedOrigin(origin: string | undefined | null): boolean {
  if (!origin) return true; // non-browser clients (CLIs, curl, tests) send none
  try {
    const o = new URL(origin);
    return isLoopbackHost(o.hostname) && (o.protocol === "http:" || o.protocol === "https:");
  } catch {
    return false;
  }
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function requestOrigin(req: IncomingMessage): string | null {
  const host = headerValue(req.headers.host)?.trim();
  if (!host) return null;
  const forwarded = headerValue(req.headers["x-forwarded-proto"])?.split(",")[0]?.trim().toLowerCase();
  const proto = forwarded === "https" || forwarded === "http" ? forwarded : "http";
  return `${proto}://${host.toLowerCase()}`;
}

/** Every header a reverse proxy uses to name its client, so one that sets only X-Real-IP is still not loopback. */
export const PROXY_HEADERS = [
  "x-forwarded-for", "x-forwarded-proto", "x-forwarded-host", "forwarded",
  "x-real-ip", "cf-connecting-ip", "true-client-ip", "x-client-ip",
] as const;

/** Security: loopback trust rests on the Host header, which any client writes, so a request is remote (never the owner)
 * when it came through a proxy, over the IPC socket, or from another machine's address, as on a LAN listener. */
export function isProxied(req: IncomingMessage): boolean {
  if (ipcPeer(req) || networkPeer(req)) return true;
  return PROXY_HEADERS.some((name) => req.headers[name] !== undefined);
}

/** A paired phone's request. The companion marks everything it forwards and the mark only narrows, so this also
 * covers the standalone companion, which has no desktop token and so never sets `companionDevice`. */
export function fromPairedDevice(req: IncomingMessage, _auth: RequestAuth): boolean {
  return req.headers?.["x-dmzbot-companion"] === "1";
}

const LOOPBACK_PEER = /^(?:127\.|::1$|::ffff:127\.)/;

/** A TCP peer other than this machine. */
export function networkPeer(req: IncomingMessage): boolean {
  const address = req.socket?.remoteAddress;
  return typeof address === "string" && !LOOPBACK_PEER.test(address);
}

/** An IPC listener's only peer is a forwarding gateway, so its requests are remote: never loopback trust. */
export function ipcPeer(req: IncomingMessage): boolean {
  const socket = req.socket;
  return Boolean(socket) && socket.remoteAddress === undefined && socket.remoteFamily === undefined;
}

export function isSameOrigin(req: IncomingMessage): boolean {
  const origin = headerValue(req.headers.origin);
  if (!origin) return true;
  const own = requestOrigin(req), presented = origin.trim().toLowerCase();
  return own !== null && presented === own;
}

/** The desktop window's session adds the owner header to every request for this server, whichever page in it asks, and
 * a saved server can be opened in that window at another loopback origin. So a browser's header counts only on a
 * same-origin request or the window's own navigation; any other page there is a different site. */
export function fromOwnPage(req: IncomingMessage): boolean {
  if (!fromBrowser(req)) return true;
  const site = headerValue(req.headers["sec-fetch-site"])?.trim().toLowerCase();
  return isSameOrigin(req) && (site === undefined || site === "same-origin" || site === "none");
}

/** Unlike isSameOrigin, a request with neither Origin nor Sec-Fetch-Site fails. */
export function provesSameOrigin(req: IncomingMessage): boolean {
  if (headerValue(req.headers.origin)) return isSameOrigin(req);
  return headerValue(req.headers["sec-fetch-site"])?.trim().toLowerCase() === "same-origin";
}

/** Remote clients arrive through a local proxy whose X-Forwarded-For names the source (Caddy overwrites the client's). */
export function requestSource(req: IncomingMessage): string {
  const peer = req.socket?.remoteAddress || "unknown";
  const viaLocalProxy = ipcPeer(req) || peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1";
  // Only the LAST hop was written by the trusted same-machine proxy.
  const hops = viaLocalProxy ? (headerValue(req.headers["x-forwarded-for"]) ?? "").split(",").map((h) => h.trim()).filter(Boolean) : [];
  const forwarded = hops.length ? hops[hops.length - 1] : undefined;
  return sanitizeSource(forwarded || peer);
}

/** Bounded and address-shaped, so a hostile header cannot put control characters in logs or grow the lockout map. */
export function sanitizeSource(value: string): string {
  const clean = value.replace(/[^\w.:%[\]-]/g, "");
  return (clean || "unknown").slice(0, 64);
}

export function labelFromUserAgent(userAgent: string | undefined): string {
  const ua = userAgent ?? "";
  if (!ua) return "Unnamed device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : /curl\//.test(ua) ? "curl" : "Client";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

export function userAgentHeader(header: IncomingHttpHeaders["user-agent"]): string | undefined {
  return typeof header === "string" ? header : header?.[0];
}

/** Fields every pairing exchange reads from the HTTP request, plus the OS a companion app names in its body (only a known
 * one is kept; it only picks the device's icon and group in the device list). */
export function pairingWireFromRequest(req: IncomingMessage, platform?: unknown): { source: string; userAgent: string | undefined; fallbackLabel: string; platform?: SessionClientPlatform } {
  const userAgent = userAgentHeader(req.headers["user-agent"]);
  const known = normalizeClientPlatform(platform);
  return { source: requestSource(req), userAgent, fallbackLabel: labelFromUserAgent(userAgent), ...(known ? { platform: known } : {}) };
}

export function parseCookies(header: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (!name) continue;
    out.set(name, part.slice(eq + 1).trim());
  }
  return out;
}

export function bearerToken(header: string | string[] | undefined): string | undefined {
  const value = headerValue(header);
  if (!value) return undefined;
  const m = /^Bearer\s+(\S+)$/i.exec(value.trim());
  return m?.[1];
}

/** Cookies are scoped by host, not port; the environment id stops a reinstalled server reading its predecessor's cookie. */
export function sessionCookieName(port: number, environmentId: string): string {
  return `dmz_session_${port}_${environmentId.replace(/[^a-z0-9]/gi, "").slice(0, 12)}`;
}

export function serializeSessionCookie(
  name: string,
  token: string,
  options: { secure: boolean; maxAgeSeconds: number },
): string {
  const parts = [`${name}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${options.maxAgeSeconds}`];
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(name: string): string {
  return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

// Security: a session of DmzBot, the Chrome extension (one bound to a copy's installation), never reaches more than what
// any signed-in person reaches (the table's `base` lines) and its own routes below, whatever role its session records, and
// never a route that makes a key or a sign-in, so nothing it opens outlives "remove DmzBot".
/** DmzBot's own routes beyond a signed-in person's base: its browser link in the person's Chrome (whose handlers decide who
 * may link). */
const DMZBOT_ROUTES: ReadonlyArray<{ methods: readonly string[]; path: RegExp }> = [
  { methods: ["POST"], path: /^\/api\/browser\/extension-link\/ticket$/ },
  { methods: ["GET"], path: /^\/api\/browser\/extension-link$/ },
];
/** A bot's API key: a credential of its own that would outlive removing DmzBot. */
const DMZBOT_NEVER: readonly RegExp[] = [/^\/api\/bots\/[\w-]+\/bot-api(?:\/|$)/];

export function dmzbotMayReach(method: string, path: string): boolean {
  if (DMZBOT_ROUTES.some((rule) => rule.methods.includes(method.toUpperCase()) && rule.path.test(path))) return true;
  return !DMZBOT_NEVER.some((never) => never.test(path)) && findRoute(method, path)?.rule === "base";
}

/** A client may change how a bot looks, never what it may do. */
const CLIENT_BOT_PATCH_FIELDS = new Set([
  "unread", "pinned", "pinnedMessageId", "color", "mascotExpression", "mascotBody", "mascotFaceColor", "mascotBodyColor", "mascotMaterial",
  "avatarId", "avatarUrl", "avatarCrop", "avatarZoom", "avatarFocusX", "avatarFocusY", "sidebarHidden", "welcomed",
]);
/** How a bot looks to everyone who sees it. */
const SHARED_LOOK_FIELDS = new Set([
  "color", "mascotExpression", "mascotBody", "mascotFaceColor", "mascotBodyColor", "mascotMaterial", "avatarId", "avatarUrl", "avatarCrop", "avatarZoom", "avatarFocusX", "avatarFocusY",
]);
/** `ownDmzBot`: the session's own DmzBot on a Team Cloud, which its member may also rename. `teamMember`: a Team Cloud
 * member's session, which changes no other bot's look. */
export function clientBotPatchViolation(body: unknown, ownDmzBot = false, teamMember = false): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "body";
  for (const key of Object.keys(body)) {
    if (ownDmzBot && key === "name") continue;
    if (!CLIENT_BOT_PATCH_FIELDS.has(key) || (teamMember && !ownDmzBot && SHARED_LOOK_FIELDS.has(key))) return key;
  }
  return null;
}

/** What the owner's paired phone may change on a bot, as on their Cloud: its look, whether it is archived, its approval
 * level, backup AIs and MCP servers. Where it runs, its folder, tools and whom it answers to stay on the host. The
 * handler still refuses Custom approval moves and Auto on This computer without the warning confirmed. */
const PAIRED_DEVICE_BOT_PATCH_FIELDS: ReadonlySet<string> = new Set([
  ...CLIENT_BOT_PATCH_FIELDS, "hidden", "approvalMode", "acknowledgeLocalAuto", "fallback", "mcpServers",
]);
export function pairedDeviceBotPatchViolation(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "body";
  return Object.keys(body).find((key) => !PAIRED_DEVICE_BOT_PATCH_FIELDS.has(key)) ?? null;
}

/** All a paired device or a Team Cloud move-in may give a bot it makes or brings in: who the bot is, how it looks, its
 * own playbooks, projects and library skills, and which of this place's models it runs on. Everything else (what it may
 * do and reach, where it runs, its department, whom it answers to or directs, whether it is the DmzBot or a package's
 * bot) only an admin on the host sets. */
const BOT_PROFILE_SETTINGS: ReadonlySet<string> = new Set([
  ...CLIENT_BOT_PATCH_FIELDS, ...BOT_PROFILE_PATCH_FIELDS, "hidden",
  "modelSelection", "requireAvailableModel", "fallback", "projects", "playbooks", "assignedSkills",
]);

/** The first field of `fields` beyond a bot's profile; null when there is none. */
export function adminOnlyBotSetting(fields: Record<string, unknown>): string | null {
  return Object.keys(fields).find((key) => !BOT_PROFILE_SETTINGS.has(key)) ?? null;
}

export function botProfileSettings(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([key]) => BOT_PROFILE_SETTINGS.has(key)));
}

/** What a Team Cloud member who can edit a bot may change: its profile and model (as a bot they bring in), which of the
 * team's connected apps and MCP servers it uses, and which built-in tool groups it is shown. Never what it may do on its
 * computer, where it runs, its department or whom it answers to or directs: those stay an admin's. */
const EDITOR_BOT_PATCH_FIELDS: ReadonlySet<string> = new Set([
  ...BOT_PROFILE_SETTINGS, "threadId", "composio", "connectorTools", "connectorScopes", "mcpServers", "toolsOff",
]);
/** A member who can only view a bot marks it read, nothing else. */
/** What the owner of a bot sets besides, in server mode, without `bots.manage` (2026-12-17-32). The one list: the screen's
 * PATCH and the bot's own `app_settings` calls both read it. `xResearch` spends the company's key and stays out. */
const OWNER_BOT_PATCH_FIELDS: ReadonlySet<string> = new Set([
  ...EDITOR_BOT_PATCH_FIELDS, "voiceNotes", "voiceNoteEveryReply", "memoryEnabled", "memoryUpkeep", "memoryLearnAboutMe", "browser", "recordBrowserSteps",
  "cacheKeepWarm", "helperModel", "parkDirectMessages",
]);
/** The first field of `body` that the owner of a bot may not set, else null. */
export const ownerBotPatchViolation = (body: Record<string, unknown>): string | null => Object.keys(body).find((key) => !OWNER_BOT_PATCH_FIELDS.has(key)) ?? null;
const VIEWER_BOT_PATCH_FIELDS: ReadonlySet<string> = new Set(["unread"]);

/** `owner`: a person of a server in server mode, on their own bot. */
export function memberBotPatchViolation(body: unknown, level: "view" | "chat" | "edit", ownDmzBot = false, teamMember = false, owner = false): string | null {
  if (level === "chat") return clientBotPatchViolation(body, ownDmzBot, teamMember);
  if (!body || typeof body !== "object" || Array.isArray(body)) return "body";
  const allowed = level === "edit" ? (owner ? OWNER_BOT_PATCH_FIELDS : EDITOR_BOT_PATCH_FIELDS) : VIEWER_BOT_PATCH_FIELDS;
  return Object.keys(body).find((key) => !allowed.has(key)) ?? null;
}

/** What a Team Cloud member may say of a bot they make: what someone who can edit a bot may change, and nothing else.
 * Its sharing, its department, whom it answers to, what it may do and where it runs are not theirs to set at creation:
 * the bot starts private to them with the server's own defaults. The first field beyond that; null when there is none. */
export function memberBotCreateViolation(body: Record<string, unknown>): string | null {
  const { settings, useDefaults: _useDefaults, ...asked } = body;
  const nested = settings && typeof settings === "object" && !Array.isArray(settings) ? Object.keys(settings) : settings === undefined ? [] : ["settings"];
  return [...Object.keys(asked), ...nested].find((key) => key === "threadId" || !EDITOR_BOT_PATCH_FIELDS.has(key)) ?? null;
}

/** Same for a room: name and reading state, never its folder or who answers. */
const CLIENT_GROUP_PATCH_FIELDS = new Set(["name", "bulletin", "unread", "pinnedMessageId", "section", "turnTimeoutMinutes"]);
export function clientGroupPatchViolation(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "body";
  for (const key of Object.keys(body)) if (!CLIENT_GROUP_PATCH_FIELDS.has(key)) return key;
  return null;
}

/** Server mode's sessions and script tokens, over identity.db (server/identity/sessions.ts). */
export interface IdentityGate {
  session(token: string): { record: SessionRecord; mustChangePassword: boolean; principal?: Principal } | null;
  scriptToken(token: string): (SessionRecord & { principal?: Principal }) | null;
  /** Security (2026-12-17-42): good only on the server's own TCP listener, from a loopback peer (see resolveRequestAuth). */ operatorCredential?(token: string): (SessionRecord & { principal?: Principal }) | null;
  sessionEnd(token: string): SessionEndCode;
  renew(sessionId: string): void;
  /** Redeems a stream ticket. */
  ticket?(ticket: string): (SessionRecord & { principal?: Principal }) | null;
}

/** Server mode's gate, set once at start, so every caller of `resolveRequestAuth` asks it. */
let installedIdentity: IdentityGate | undefined;
export function useIdentityGate(gate: IdentityGate | undefined): void {
  installedIdentity = gate;
}

/** The server mode session the request's cookie names, for a public page that must know whose browser it is in. It opens no
 * route; null without one, or while a password change is due. */
export function signedInBrowser(req: IncomingMessage): { record: SessionRecord; principal?: Principal } | null {
  const token = parseCookies(headerValue(req.headers.cookie)).get(IDENTITY_SESSION_COOKIE);
  const found = token ? installedIdentity?.session(token) : null;
  return found && !found.mustChangePassword ? found : null;
}

/** All that a session with a password change due may reach: making the change, and leaving. */
const PASSWORD_CHANGE_ROUTES = new Set([
  "POST /api/identity/me/password", "POST /api/identity/reauth", "POST /api/identity/reauth/code", "POST /api/auth/logout",
  "GET /api/identity/me", "GET /api/auth/session",
]);

export interface ResolveOptions {
  /** In server mode, the only source of sessions: nothing from `sessions` or `cookieName` opens one. */
  identity?: IdentityGate;
  sessions: SessionDirectory;
  cookieName: string;
  streamPath: string;
  url: URL;
  features?: { sharedComputers?: boolean; perBotLocalVm?: boolean };
  /** Why a session made for one task may not make this request (a Team Cloud's sign-in that moves one bot in), else null. */
  restricted?(session: SessionRecord, method: string, path: string, url: URL): string | null;
  /** The sentence a person reads when their session lacks the scope for this request; null keeps the bare refusal. */
  scopeRefusal?(method: string, path: string): string | null;
  /** Server mode: whether an Authorization header is a live turn's bearer, for the internal routes of a bot. Absent: none is. */
  turnBearer?(header: string | string[] | undefined, method: string, path: string): boolean;
}

function mutatingPublicRoute(method: string, path: string): boolean {
  const upper = method.toUpperCase();
  // A legacy GET that syncs upstream state and can resume a paused turn: classify by effect, not verb.
  if (
    upper === "GET" &&
    /^\/api\/bots\/[\w-]+\/connector-cards\/[\w-]+\/status$/.test(path)
  ) return true;
  // Hands out a desktop's VNC password and control.
  if (path.startsWith("/api/desktop-viewer/")) return true;
  // Hand out a stored secret to a loopback reader: a webhook's address, a Local VM's viewer password, the keys an MCP
  // server's URL or arguments hold.
  if (upper === "GET" && (/^\/api\/webhooks\/[\w-]+\/address$/.test(path) || /^\/api\/(?:bots\/[\w-]+\/)?local-computer$/.test(path) ||
    path === "/api/mcp/servers")) return true;
  // Tells how many chats answer and asks npm for engine and AI app versions: Update all's and Settings', never a local program's.
  if (path === "/api/updates/engines" || path === "/api/updates/clis") return true;
  // Holds this server's restart for an update: the updater's (Update all or the quiet install), never a local program's.
  if (path === "/api/updates/hold") return true;
  // Drives a bot's browser: a WebSocket upgrade is a GET, but what it carries is input.
  if (/^\/api\/bots\/[\w-]+\/browser\/(?:stream|desktop)$/.test(path)) return true;
  if (["GET", "HEAD", "OPTIONS"].includes(upper)) return false;
  // Internal routes carry their own per-boot authorization; pairing-code exchange is public (the one-time code is its authorization).
  return !path.startsWith("/api/internal/") &&
    path !== "/api/testing/internal-capability" &&
    path !== "/api/auth/pair" &&
    path !== "/api/pair";
}

/** What each admitted session's request was let in as, and how to judge it the same way again. */
const admitted = new WeakMap<IncomingMessage, { auth: RequestAuth; again: () => RequestAuthResult }>();

/** Security invariant: a body can take minutes to arrive, however small, and what is written or spent from it is asked
 * of the sender again once it is here: the gate's own judgement (session live, person active, the route still theirs;
 * 401 or 403 thrown). The request's own `auth` then takes what the profile holds now, in place, so every later `may`
 * on it answers for now; who is asking does not change. In server mode every JSON body read with `readBody` is asked
 * this on arrival; a handler that reads the bytes itself calls it (late-body-ratchet.test.ts). */
export function requireSender(req: IncomingMessage, auth: RequestAuth): RequestAuth {
  const found = admitted.get(req);
  if (!found) return auth;
  const again = found.again();
  if (!again.auth) throw Object.assign(new Error(again.error), { status: again.status }, userErrorFields(again));
  const held = found.auth;
  if (held.kind === "session" && again.auth.kind === "session") {
    held.scopes = again.auth.scopes;
    const now = again.auth.principal;
    if (held.principal && now) Object.assign(held.principal, { profile: now.profile, permissions: now.permissions });
  }
  return held;
}

export function resolveRequestAuth(req: IncomingMessage, options: ResolveOptions): RequestAuthResult {
  const method = req.method ?? "GET";
  const path = options.url.pathname;
  const deny = (status: 401 | 403, body: string | UserError): RequestAuthResult =>
    typeof body === "string" ? { auth: null, status, error: body } : { auth: null, status, error: body.error, errorKey: body.errorKey, errorParams: body.errorParams };

  // A presented session credential wins over the loopback rule.
  const bearer = bearerToken(req.headers.authorization);
  const identity = options.identity ?? installedIdentity;
  // A bot's internal routes take the turn's bearer and nothing else: no session is looked at, nor where the request comes from.
  if ((findRoute(method, path)?.rule === "turn")) {
    const verdict = judgeRoute(method, path, options.turnBearer?.(req.headers.authorization, method, path) ? { kind: "turn" } : { kind: "stranger" });
    // Security: whatever the table says, a turn's auth goes to no route but the internal ones.
    if (verdict.allow) return path.startsWith("/api/internal/") ? { auth: { kind: "turn" }, status: 401, error: "" } : deny(403, "forbidden");
    return verdict.status === 401 ? deny(401, "unauthorized") : denyRoute(verdict, method, path);
  }
  const cookies = parseCookies(headerValue(req.headers.cookie));
  const cookie = (cookies.get(IDENTITY_SESSION_COOKIE)) ?? cookies.get(options.cookieName);
  const ticket = path === options.streamPath ? options.url.searchParams.get("ticket") : null;
  let session: (SessionRecord & { principal?: Principal }) | null = null;
  let principal: Principal | undefined;
  let via: "bearer" | "cookie" | "ticket" | null = null;
  let changePasswordFirst = false;
  {
    if (bearer?.startsWith("dmzt_") || bearer?.startsWith("dmz_sess_") || bearer?.startsWith("dmzo_")) {
      session = (bearer.startsWith("dmzo_") ? (isProxied(req) ? null : identity?.operatorCredential?.(bearer)) : identity?.scriptToken(bearer)) ?? null;
      principal = session?.principal;
      via = "bearer";
    } else if (ticket) {
      session = identity?.ticket?.(ticket) ?? null;
      principal = session?.principal;
      via = "ticket";
    } else if (cookie) {
      const found = identity?.session(cookie);
      session = found?.record ?? null;
      principal = found?.principal;
      changePasswordFirst = found?.mustChangePassword ?? false;
      via = "cookie";
    }
  }

  if (session && via) {
    if (via === "cookie" && !isSameOrigin(req)) return deny(403, userError("serverError.auth.crossOrigin"));
    // A browser sign-in's session is its cookie, never a bearer token.
    if (via === "bearer" && session.cookieOnly) return deny(401, userError("serverError.auth.browserSessionBearer"));
    if (via === "cookie" && session.cookieOnly && (!["GET", "HEAD", "OPTIONS"].includes(method) || mutatingPublicRoute(method, path)) &&
      !provesSameOrigin(req)) {
      return deny(403, userError("serverError.auth.browserSessionOwnPage"));
    }
    if (changePasswordFirst && !PASSWORD_CHANGE_ROUTES.has(`${method} ${path}`)) {
      return deny(403, userError("serverError.identity.passwordChangeRequired"));
    }
    const narrowed = options.restricted?.(session, method, path, options.url) ?? null;
    if (narrowed) return deny(403, narrowed);
    if (session.installation && !dmzbotMayReach(method, path)) {
      return deny(403, options.scopeRefusal?.(method, path) ?? userError("serverError.auth.lacksScope", { scope: "admin" }));
    }
    {
      // The table of permissions decides, before any handler runs. A session without a principal holds nothing.
      const verdict = judgeRoute(method, path, {
        kind: "person", permissions: principal?.permissions ?? new Set<Permission>(), credential: principal?.credential ?? (via === "bearer" ? "token" : "browser"),
      });
      if (!verdict.allow) return denyRoute(verdict, method, path);
    }
    // Redeeming a stream ticket does not renew: an unattended open stream must not keep a session alive.
    if (via !== "ticket") (identity!).renew(session.id);
    const scopes: readonly Scope[] = session.installation ? ["client"] : session.scopes;
    const auth: RequestAuth = { kind: "session", session, via, scopes, ...(principal ? { principal } : {}) };
    // The first judgement is the gate's own; a later caller with narrower options does not replace it.
    if (!admitted.has(req)) {
      admitted.set(req, { auth, again: () => resolveRequestAuth(req, options) });
      onParsedBody(req, () => { requireSender(req, auth); return null; });
    }
    return { auth, status: 401, error: "" };
  }

  // A removed member's invalid credential must not fall back to loopback owner.
  if (via) {
    const presented = via === "bearer" ? bearer : via === "cookie" ? cookie : null;
    if (!presented) return deny(401, userError("serverError.auth.sessionExpired"));
    const code = (identity?.sessionEnd(presented) ?? "session_unknown");
    return { ...deny(401, userError(SESSION_END_KEYS[code])), code };
  }

  // Security invariant: in server mode where a request comes from gives it nothing, for every bot's shell is on this machine
  // too. A stranger has only to sign in; the server answers what is public, and what is off, by itself.
  return deny(401, userError("serverError.identity.signIn"));
}
