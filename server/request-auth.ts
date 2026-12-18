// Loopback requests (Host and Origin both loopback) or paired sessions (bearer, cookie, stream ticket); a session swaps the loopback rule for same-origin (CSRF) and a scope check.
// Browsers never get loopback trust: a page a bot opens is a browser on this machine too.
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { normalizeClientPlatform, type SessionClientPlatform } from "../shared/session-device.ts";
import type { SessionEndCode } from "../shared/session-end.ts";

import { BOT_PROFILE_PATCH_FIELDS } from "./bot-profile.ts";
import type { Scope, SessionRecord, SessionRegistry } from "./sessions.ts";
import { denyReason as companionDenial, isCompanionNotice } from "../companion/src/routes.ts";
import type { ServerTextParams } from "../shared/server-text.ts";
import { userError, userErrorFields, type UserError, type UserErrorKey } from "./user-errors.ts";
import { IDENTITY_SESSION_COOKIE, readServerMode } from "./identity/server-mode.ts";
import { findRoute, judgeRoute } from "./identity/route-gate.ts";
import { denyRoute } from "./identity/route-refusal.ts";
import type { Principal } from "./identity/sessions.ts";
import { onParsedBody } from "./harness/http.ts";
import type { Permission } from "../shared/identity/permissions.ts";

/** `owner`: the machine's owner. `service`: a shared server where every bot's shell is a loopback caller too,
 * so loopback without a session may reach only SERVICE_ALLOW. `none`: server mode, where it is a stranger like any other. */
export type LoopbackTrust = "owner" | "service" | "none";

export type RequestAuth =
  /** A bot's live turn, on the internal routes alone. Who asked for it is turnActors.turnActorOf; what it may do, mayTurn. */
  | { kind: "turn" }
  | {
    kind: "loopback"; scopes: readonly Scope[]; trust?: "service";
    /** Set only on the verified companion-token path: the sidecar's id for the phone that authenticated. */
    companionDevice?: string;
    /** Set only when the desktop's capability came from no browser page: the app's own main process (move-back.ts). */
    desktopMain?: true;
    /** Set only for a person at this computer: the desktop app's own window or main process with its verified capability,
     * or, on a development server run from source, this machine's own browser. Never a phone, a proxy or another machine. */
    desktopViewer?: true;
  }
  | {
    kind: "session"; session: SessionRecord; via: "bearer" | "cookie" | "ticket"; scopes: readonly Scope[];
    /** Server mode only: who is calling and what their profile gives them now. */
    principal?: Principal;
  };

/** Whether a request may do what `permission` stands for. Server mode answers by the person's permissions; the local mode,
 * which has no profiles, answers by the two scopes it has: the owner and the admin may, a client may not (ADR 0010, 4 and 5). */
export function may(auth: RequestAuth, permission: Permission): boolean {
  if (auth.kind === "session" && auth.principal) return auth.principal.permissions.has(permission);
  return ownerOrAdmin(auth);
}

/** `may`, but in local mode exactly the scope check a surface has always made: a client-scoped loopback caller is no admin there. */
export function mayOrAdminScope(auth: RequestAuth, permission: Permission): boolean {
  return auth.kind === "session" && auth.principal ? auth.principal.permissions.has(permission) : auth.kind !== "turn" && auth.scopes.includes("admin");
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

const LOOPBACK_SCOPES: readonly Scope[] = ["admin", "client"];
const SERVICE_SCOPES: readonly Scope[] = ["client"];

/** Local mode only. What a `service`-trust loopback caller may reach: health and identity, the cloud Slack worker's routes (it
 * shares the workspace's network namespace), and the turn-scoped capability routes, whose bearer the handler checks.
 *
 * Open risk: a bot's shell is a loopback caller too, so it can do everything the Slack worker does: post into any
 * bot's thread through the guarded route, including an existing Full-access thread, open new Full-access threads
 * while the operator's shared Full access is on, stop a request and decline a card. Planned fix: a relay token only
 * the Slack worker holds, so these routes stop answering session-less loopback. */
export const SERVICE_ALLOW: ReadonlyArray<{ methods: readonly string[]; path: RegExp }> = [
  { methods: ["GET"], path: /^\/api\/health$/ },
  { methods: ["GET"], path: /^\/api\/health\/engines$/ }, // a count: deploy/update.sh checks the server can still start a bot
  { methods: ["GET"], path: /^\/api\/auth\/session$/ },
  { methods: ["GET"], path: /^\/api\/brand$/ },
  { methods: ["GET"], path: /^\/api\/seats$/ }, // a number: the DmzBot connector on the same server reads it
  { methods: ["GET"], path: /^\/api\/bots$/ },
  { methods: ["GET"], path: /^\/api\/threads\/[\w-]+\/messages$/ },
  { methods: ["GET"], path: /^\/api\/attachments\/[\w.-]+$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/tasks$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/messages\/guarded$/ },
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/requests\/[\w-]+$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/requests\/[\w-]+\/interrupt$/ },
  { methods: ["DELETE"], path: /^\/api\/bots\/[\w-]+\/queue\/[\w-]+$/ },
  { methods: ["POST"], path: /^\/api\/threads\/[\w-]+\/respond$/ }, // decline only: see the handler
  { methods: ["GET", "POST", "PUT", "PATCH", "DELETE"], path: /^\/api\/internal\// }, // capability bearer checked in the handler
  { methods: ["POST"], path: /^\/api\/testing\/internal-capability$/ }, // exists only with its private key
];

export function serviceAllowed(method: string, path: string): boolean {
  const upper = method.toUpperCase();
  return SERVICE_ALLOW.some((rule) => rule.methods.includes(upper) && rule.path.test(path));
}

/** Owner-trust loopback (the desktop app) or an admin-scoped session (a paired owner device, the owner's Cloud session);
 * never service-trust loopback (a shared server's bot shells) or a guest. */
export function ownerOrAdmin(auth: RequestAuth): boolean {
  return auth.kind === "loopback" ? auth.trust !== "service" : auth.kind === "session" && auth.scopes.includes("admin");
}

/** Packaged desktop: `owner`. Else DMZ_LOOPBACK_TRUST=owner|service; unset, a headless server gets `owner`. Any other value fails closed. Server mode: always `none`.
 * `localBrowsers`: see localBrowserTrust. */
export function resolveLoopbackTrust(input: {
  env?: NodeJS.ProcessEnv;
  desktopManaged: boolean;
  /** This server runs from TypeScript source rather than a build. */
  fromSource?: boolean;
}): { trust: LoopbackTrust; reason: string; warning?: string; localBrowsers: boolean } {
  const resolved = loopbackTrust(input);
  const browsers = localBrowserTrust(input.env ?? process.env, input.fromSource === true && !input.desktopManaged, resolved.trust);
  const warning = [resolved.warning, browsers.warning].filter(Boolean).join("; ");
  return { trust: resolved.trust, reason: resolved.reason, ...(warning ? { warning } : {}), localBrowsers: browsers.trusted };
}

function loopbackTrust(input: Parameters<typeof resolveLoopbackTrust>[0]): { trust: LoopbackTrust; reason: string; warning?: string } {
  const raw = (input.env ?? process.env).DMZ_LOOPBACK_TRUST;
  const requested = raw?.trim().toLowerCase();
  if (readServerMode(input.env ?? process.env)) return { trust: "none", reason: "server mode" };
  if (input.desktopManaged) {
    return { trust: "owner", reason: "desktop app", ...(raw !== undefined ? { warning: "DMZ_LOOPBACK_TRUST is ignored in the desktop app" } : {}) };
  }
  if (requested === "owner" || requested === "service") {
    return { trust: requested, reason: "DMZ_LOOPBACK_TRUST" };
  }
  if (raw !== undefined && requested !== "") {
    return { trust: "service", reason: "DMZ_LOOPBACK_TRUST", warning: `DMZ_LOOPBACK_TRUST="${raw.replace(/[^\w.-]/g, "").slice(0, 40)}" is not owner or service; using service` };
  }
  return { trust: "owner", reason: "self-hosted default" };
}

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

const LOCAL_BROWSER_TRUST = "DMZ_DEV_TRUST_LOCAL_BROWSER";

/** Development only: a server run from a source checkout (`pnpm dev:server`, test fixtures) lets this machine's browsers in
 * as before, because Vite's dev proxy forwards them; a packaged, bundled, hosted or service-trust server ignores it. */
function localBrowserTrust(env: NodeJS.ProcessEnv, fromSource: boolean, trust: LoopbackTrust): { trusted: boolean; warning?: string } {
  if (env[LOCAL_BROWSER_TRUST] !== "1") return { trusted: false };
  if (!fromSource || trust !== "owner") {
    return { trusted: false, warning: `${LOCAL_BROWSER_TRUST} is ignored: it applies only to a development server run from source with owner trust` };
  }
  return { trusted: true, warning: `${LOCAL_BROWSER_TRUST}=1: browsers on this machine act as the owner (development only)` };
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

/** Security (2026-12-17-42): the operator credential is good only on the channel the CLI uses inside the container: the
 * server's own TCP listener, a loopback peer, no proxy header. The Caddy socket, a published port (the docker-proxy
 * peer is the bridge address) and any forwarded request are refused, whatever the Host header says. */
export const operatorChannel = (req: IncomingMessage): boolean => !isProxied(req);

/** A paired phone's request. The companion marks everything it forwards and the mark only narrows, so this also
 * covers the standalone companion, which has no desktop token and so never sets `companionDevice`. */
export function fromPairedDevice(req: IncomingMessage, auth: RequestAuth): boolean {
  return (auth.kind === "loopback" && auth.companionDevice !== undefined) || req.headers?.["x-dmzbot-companion"] === "1";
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

/** One Skill Burger's name segment, as `shared/skill-md.ts` defines it. */
const SKILL_BURGER_NAME = "[a-z0-9]+(?:-[a-z0-9]+)*";
const SKILL_BURGER_NAME_PATH = new RegExp(`^/api/skill-burgers/${SKILL_BURGER_NAME}$`);
const SKILL_BURGER_PATHS_PATH = new RegExp(`^/api/skill-burgers/${SKILL_BURGER_NAME}/paths$`);

/** What a `client` session may do. Default deny: a new route is admin-only until listed here. */
export const CLIENT_ALLOW: ReadonlyArray<{
  methods: readonly string[];
  path: RegExp;
  feature?: "sharedComputers" | "perBotLocalVm";
  memberOnly?: boolean;
}> = [
  { methods: ["GET"], path: /^\/api\/auth\/session$/ },
  // server mode: a person's own account
  { methods: ["GET", "POST", "DELETE"], path: /^\/api\/identity\/(?:me|reauth)(?:\/|$)/ },
  { methods: ["GET"], path: /^\/api\/notifications$/ },
  { methods: ["POST"], path: /^\/api\/notifications\/read-all$/ },
  { methods: ["POST"], path: /^\/api\/notifications\/clear$/ },
  { methods: ["POST"], path: /^\/api\/notifications\/[\w-]+\/read$/ },
  // the update check only reads a version
  { methods: ["GET"], path: /^\/api\/updates\/check$/ },
  { methods: ["POST"], path: /^\/api\/auth\/stream-ticket$/ },
  { methods: ["POST"], path: /^\/api\/auth\/logout$/ },
  // A Team Cloud member's own themes: the route answers each person with theirs alone, and a limited session elsewhere with none.
  { methods: ["GET", "PUT", "PATCH", "POST", "DELETE"], path: /^\/api\/themes(?:\/[a-z0-9-]+(?:\/(?:duplicate|export))?)?$/ },
  { methods: ["GET", "HEAD"], path: /^\/api\/theme-assets\/[a-z0-9-]+\/[\w.-]+$/ },
  // A Team Cloud member's own Claude subscription sign-in, in their own engine home; anywhere else it is not found.
  { methods: ["POST"], path: /^\/api\/instances\/[\w.-]+\/own-auth\/(?:start|complete|cancel|sign-out)$/ },
  { methods: ["GET"], path: /^\/api\/instances\/[\w.-]+\/own-auth\/status$/ },
  // A self-hosted member's own code for DmzBot: it carries their address and scopes, never more.
  { methods: ["POST"], path: /^\/api\/auth\/member-code$/ },
  // A Team Cloud member's own phone: the code carries their address and role, never more (routes/team-phone.ts).
  { methods: ["POST"], path: /^\/api\/team\/phone-pairing$/ },
  // The phones those codes opened: a member lists and removes their own only (routes/team-phone.ts visiblePhones).
  { methods: ["GET"], path: /^\/api\/team\/phones$/ },
  { methods: ["DELETE"], path: /^\/api\/team\/phones\/[\w-]+$/ },
  // Own desktop connector, bound to a private secret; listed only while features.sharedComputers is on.
  { methods: ["POST"], path: /^\/api\/shared-computers\/(?:connect|[\w-]+\/(?:poll|lease|result|disconnect))$/, feature: "sharedComputers" },
  { methods: ["GET"], path: /^\/api\/shared-computers$/, feature: "sharedComputers" },
  // The same desktop's device link: a WebSocket bound to that secret too.
  { methods: ["GET"], path: /^\/api\/shared-computers\/[\w-]+\/link$/, feature: "sharedComputers" },
  // This phone's own apps, keyed by its session (routes/phones.ts): register, poll, lease, answer.
  { methods: ["GET", "PUT", "DELETE"], path: /^\/api\/phones\/self$/ },
  { methods: ["GET"], path: /^\/api\/phones\/self\/jobs$/ },
  { methods: ["POST"], path: /^\/api\/phones\/self\/jobs\/[\w-]+\/(?:lease|result)$/ },
  { methods: ["GET"], path: /^\/api\/health$/ },
  { methods: ["GET"], path: /^\/api\/brand$/ },
  { methods: ["GET"], path: /^\/api\/events$/ },
  // reads that carry no secrets
  { methods: ["GET"], path: /^\/api\/bots$/ },
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+$/ },
  { methods: ["GET"], path: /^\/api\/team-map$/ },
  // Members need instance capabilities (queueing) to steer running turns; the route itself requires only a valid session.
  { methods: ["GET"], path: /^\/api\/instances$/ },
  // a link into the organisation's Admin: identifiers only, and Admin authorizes its own visitor
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/slack-management$/ },
  // what a bot made in the conversations this viewer can read, the same rows those conversations' messages show (routes/bot-library.ts)
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/library$/ },
  { methods: ["GET"], path: /^\/api\/search$/ },
  { methods: ["GET"], path: /^\/api\/threads\/[\w-]+\/goals$/ },
  { methods: ["GET"], path: /^\/api\/threads\/[\w-]+\/messages$/ },
  { methods: ["GET"], path: /^\/api\/threads\/[\w-]+\/messages\/[\w-]+\/image$/ },
  { methods: ["GET"], path: /^\/api\/threads\/[\w-]+\/messages\/[\w-]+\/tool$/ },
  // an app row's document is transcript data, read under the transcript's rules
  { methods: ["GET"], path: /^\/api\/threads\/[\w-]+\/messages\/[\w-]+\/app(?:\/download)?$/ },
  { methods: ["GET"], path: /^\/api\/threads\/[\w-]+\/export$/ },
  { methods: ["GET"], path: /^\/api\/threads\/[\w-]+\/evidence(?:\.tar|\/[A-Za-z0-9-]{8,64}\/step-\d{6,12}\.jpg)?$/ },
  { methods: ["GET", "POST"], path: /^\/api\/threads\/[\w-]+\/messages\/[\w-]+\/file$/ },
  { methods: ["GET"], path: /^\/api\/threads\/[\w-]+\/job$/ },
  { methods: ["POST"], path: /^\/api\/threads\/[\w-]+\/job\/[\w-]+\/stop$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/messages$/ },
  // Only says whether a line is a stop, so the Team map knows where an @everyone line goes (routes/stop-line.ts).
  { methods: ["POST"], path: /^\/api\/stop-line$/ },
  // One suggested next line for a conversation the caller reads and may write in (routes/suggested-reply.ts).
  { methods: ["POST"], path: /^\/api\/suggested-reply$/ },
  // A /btw side question on a conversation the caller reads and may write in, and its dismissal (routes/side-question.ts).
  { methods: ["POST"], path: /^\/api\/side-question$/ },
  { methods: ["DELETE"], path: /^\/api\/side-question\/[\w-]+$/ },
  // Save or send a draft card in a conversation the caller reads and may write in (email-draft-card.ts).
  { methods: ["POST"], path: /^\/api\/email-draft$/ },
  // Save the person's version of a bot's draft block (draft-block.ts).
  { methods: ["POST"], path: /^\/api\/draft-block$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/messages\/[\w-]+\/edit$/ },
  { methods: ["POST", "DELETE"], path: /^\/api\/bots\/[\w-]+\/setup-request$/ }, // Set me up: what a typed /setup could do
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/active-branch$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/compact$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/start-fresh$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/skill-review$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/context$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/helper-followup$/ }, // DmzBot's own person only: see mayFollowUp
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/interrupt$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/read$/ },
  { methods: ["DELETE"], path: /^\/api\/bots\/[\w-]+\/queue\/[\w-]+$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/queue\/[\w-]+\/steer$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/tasks$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/tasks\/[\w-]+\/forks$/ },
  { methods: ["POST", "PATCH", "DELETE"], path: /^\/api\/bots\/[\w-]+\/tasks\/[\w-]+$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/tasks\/[\w-]+\/title$/ },
  { methods: ["PATCH"], path: /^\/api\/bots\/[\w-]+\/profile$/ },
  { methods: ["PATCH"], path: /^\/api\/bots\/[\w-]+$/ }, // display fields only: see clientBotPatchViolation
  // A Team Cloud member makes a bot of their own and deletes it while nobody else can use it: the handlers refuse every
  // other session without the admin scope, and a member's bot takes only what memberBotCreateViolation allows.
  { methods: ["POST"], path: /^\/api\/bots$/ },
  { methods: ["DELETE"], path: /^\/api\/bots\/[\w-]+$/ },
  { methods: ["PUT"], path: /^\/api\/bots\/order$/ }, // the fleet's display order; the handler accepts only bots the caller sees
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/respond$/ },
  { methods: ["POST"], path: /^\/api\/threads\/[\w-]+\/respond$/ },
  { methods: ["POST"], path: /^\/api\/threads\/[\w-]+\/undo$/ }, // whoever may answer the card: see the handler
  { methods: ["GET"], path: /^\/api\/bursts\/[\w-]+$/ }, // whoever sees the chat: see the handler
  { methods: ["POST"], path: /^\/api\/bursts\/[\w-]+\/(?:run|cancel|retry|edit)$/ }, // whoever may answer the card: see the handler
  { methods: ["PATCH"], path: /^\/api\/bots\/[\w-]+\/cards\/[\w-]+$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/secret-cards\/[\w-]+\/(?:resume|dismiss)$/ },
  // A secret only the conversation's own person may type in: kept behind the card, never in Settings (routes/secret-cards.ts).
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/secret-cards\/[\w-]+\/save$/ },
  // Save a login: the password goes to the encrypted store, and no client route reads one back.
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/sign-in-cards\/[\w-]+\/(?:done|cancel|save-login)$/ },
  // Where a login saved from the card would fill: the host of the bot's open page, which its live view shows anyway.
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/sign-in-cards\/[\w-]+\/save-login$/ },
  // A member reaches only the bots shown to them.
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/browser\/live$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/browser\/action$/ },
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/browser\/(?:stream|download\/[\w-]+)$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/browser\/upload$/ },
  // A bot's Data, read-only as a phone shows it: the sheet and tables, a page of a table or card (a catalog lookup, never
  // SQL), a chart card's picture. Running, changing and exporting stay an admin's (data/routes.ts).
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/data$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/data\/page$/ },
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/data\/cards\/c_\d+\/image$/ },
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/connector-cards\/[\w-]+\/status$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/connector-cards\/[\w-]+\/(?:resume|dismiss)$/ },
  // A member signs in to their own MCP server from its card; the handler keeps an app's card and a shared server's an admin's.
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/connector-cards\/[\w-]+\/authorize$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/always-allow$/ }, // must match a pending card
  // an app reaches only its own MCP server, under the bot's rules; its context is bounded text
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/apps\/[\w-]+\/(?:rpc|context)$/ },
  { methods: ["POST"], path: /^\/api\/groups$/ },
  { methods: ["POST"], path: /^\/api\/groups\/(?:default|cross-department)$/ },
  { methods: ["POST"], path: /^\/api\/groups\/[\w-]+\/messages$/ },
  { methods: ["GET"], path: /^\/api\/groups\/[\w-]+\/tasks\/[\w-]+\/owners$/ }, // names only, of people who see the thread
  { methods: ["POST"], path: /^\/api\/groups\/[\w-]+\/interrupt$/ },
  { methods: ["POST"], path: /^\/api\/groups\/[\w-]+\/members\/[\w-]+\/compact$/ },
  { methods: ["POST"], path: /^\/api\/groups\/[\w-]+\/read$/ },
  { methods: ["DELETE"], path: /^\/api\/groups\/[\w-]+\/queue\/[\w-]+$/ },
  { methods: ["POST"], path: /^\/api\/groups\/[\w-]+\/queue\/[\w-]+\/steer$/ },
  { methods: ["POST"], path: /^\/api\/groups\/[\w-]+\/tasks$/ },
  { methods: ["GET"], path: /^\/api\/groups\/[\w-]+\/threads\/summary$/ },
  { methods: ["POST"], path: /^\/api\/groups\/[\w-]+\/tasks\/[\w-]+\/forks$/ },
  { methods: ["POST", "PATCH", "DELETE"], path: /^\/api\/groups\/[\w-]+\/tasks\/[\w-]+$/ },
  { methods: ["PATCH"], path: /^\/api\/groups\/[\w-]+$/ }, // display fields only: see clientGroupPatchViolation
  { methods: ["POST"], path: /^\/api\/threads\/[\w-]+\/messages\/[\w-]+\/reactions$/ },
  { methods: ["POST"], path: /^\/api\/attachments$/ },
  { methods: ["GET"], path: /^\/api\/attachments\/[\w.-]+$/ },
  { methods: ["DELETE"], path: /^\/api\/attachments\/[\w.-]+$/ }, // only the uploader's, only while nothing uses it
  { methods: ["POST"], path: /^\/api\/files$/ },
  // voice: labels and audio, never the key
  { methods: ["GET"], path: /^\/api\/tts\/voices$/ },
  { methods: ["POST"], path: /^\/api\/tts\/prepare$/ },
  { methods: ["POST"], path: /^\/api\/tts\/speak$/ },
  // routines: the input carries no cwd or permission field
  { methods: ["GET"], path: /^\/api\/routines$/ },
  { methods: ["POST"], path: /^\/api\/routines$/ },
  { methods: ["PATCH", "DELETE"], path: /^\/api\/routines\/[\w-]+$/ },
  { methods: ["POST"], path: /^\/api\/routines\/[\w-]+\/run$/ },
  { methods: ["POST"], path: /^\/api\/routine-runs\/[\w-]+\/(?:cancel|seen)$/ },
  { methods: ["POST"], path: /^\/api\/routine-runs\/seen-all$/ },
  // webhook list is secret-free; creating or rotating one is not
  { methods: ["GET"], path: /^\/api\/webhooks$/ },
  // app-event automations: the list carries no credential; creating or changing one is the owner's
  { methods: ["GET"], path: /^\/api\/app-triggers$/ },
  // counts and lines from the threads this viewer can see; engine and app fixes only for an admin
  { methods: ["GET"], path: /^\/api\/today$/ },
  // configured-or-not booleans; the handler strips the few identifying fields for clients
  { methods: ["GET"], path: /^\/api\/config$/ },
  // a person's own "About you" on a Team Cloud
  { methods: ["GET", "PUT"], path: /^\/api\/me$/ },
  // their own "Email me when I'm away" switch on a Team Cloud
  { methods: ["GET", "PUT"], path: /^\/api\/me\/away-emails$/ },
  // what a bot remembers about the signed-in person on a Team Cloud: their own layer only (routes/bot-memory.ts ownLayer)
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/memory\/mine$/ },
  { methods: ["GET", "PUT", "DELETE"], path: /^\/api\/bots\/[\w-]+\/memory\/mine\/file$/ },
  // a Team Cloud member saving a line to a bot's team memory: only its author or an admin removes a line
  { methods: ["GET", "POST"], path: /^\/api\/bots\/[\w-]+\/memory\/team$/ },
  { methods: ["DELETE"], path: /^\/api\/bots\/[\w-]+\/memory\/team\/[\w-]+$/ },
  // a Team Cloud member's own connections: only the session's own person, never a value back
  { methods: ["GET"], path: /^\/api\/team\/my-connections$/ },
  { methods: ["POST"], path: /^\/api\/team\/my-connections\/(?:apps\/[\w-]{1,64}\/connect|mcp\/[a-z][a-z0-9_-]{0,31}\/sign-in)$/ },
  { methods: ["PUT"], path: /^\/api\/team\/my-connections\/mcp\/[a-z][a-z0-9_-]{0,31}\/key$/ },
  { methods: ["DELETE"], path: /^\/api\/team\/my-connections\/(?:apps\/[\w-]{1,64}|mcp\/[a-z][a-z0-9_-]{0,31})$/ },
  // a Team Cloud member's own saved secrets, by name only: the handler lists and deletes the session's own alone (routes/vault.ts)
  { methods: ["GET"], path: /^\/api\/vault$/ },
  { methods: ["DELETE"], path: /^\/api\/vault\/secrets\/[\w-]{1,128}$/ },
  // the person opened the app: their own brief on a Team Cloud, nothing recorded for anyone else
  { methods: ["POST"], path: /^\/api\/presence\/active$/ },
  // which shared conversation a team member's window shows: the handler keeps only one they and others may read
  { methods: ["POST"], path: /^\/api\/presence\/here$/ },
  // what a bot asks of this person: their own questions and approvals only
  { methods: ["GET"], path: /^\/api\/needs-you$/ },
  // a person's own inbox: its lines, how many wait, and one of them read, unread again or done; the handler serves the session's own alone
  { methods: ["GET"], path: /^\/api\/inbox(?:\/count)?$/ },
  { methods: ["POST"], path: /^\/api\/inbox\/read-all$/ },
  { methods: ["POST"], path: /^\/api\/inbox\/[\w-]+\/(?:read|unread|done)$/ },
  // who a Team Cloud bot can report to, and handing over a bot the member owns: the handler checks who may
  { methods: ["GET"], path: /^\/api\/team\/people$/ },
  { methods: ["GET"], path: /^\/api\/sidebar-sections\/meta$/ },
  // a department's people, its bots (those the Lead can edit) and its brief: the handlers take the owner, an admin, or a Lead of that very department
  // (department-access.ts mayManageDepartment) and answer anyone else as they answer a missing department
  { methods: ["PUT"], path: /^\/api\/sidebar-sections\/(?:members|bots|defaults)$/ },
  { methods: ["GET", "PUT"], path: /^\/api\/section-context$/ },
  // the workspace's banner picture: everyone signed in here sees it; changing it (PUT, DELETE) is an admin's
  { methods: ["GET"], path: /^\/api\/workspace\/banner$/ },
  // the project's announcement cards, the same public file for everyone (routes/announcements.ts)
  { methods: ["GET"], path: /^\/api\/announcements$/ },
  // a teammate's picture: the handler serves it to the team's own members only
  { methods: ["GET"], path: /^\/api\/team\/people\/p_[\w-]{22}\/picture$/ },
  { methods: ["PUT"], path: /^\/api\/bots\/[\w-]+\/reports-to$/ },
  // a Team Cloud bot's sharing: the handler lets only someone who can edit the bot change it
  { methods: ["PUT"], path: /^\/api\/bots\/[\w-]+\/access$/ },
  // a bot's API: anyone who sees the bot reads whether it is on; the handler lets only someone who can edit the bot change it
  { methods: ["GET", "POST"], path: /^\/api\/bots\/[\w-]+\/bot-api$/ },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/bot-api\/new-key$/ },
  // what the viewer's own bots put online, from conversations they can read; the handler deletes only what is theirs
  { methods: ["GET"], path: /^\/api\/published-apps(?:\/framing)?$/ },
  { methods: ["POST"], path: /^\/api\/published-apps\/delete$/ },
  // the apps a person saved from bots' pages: the handler shows and changes only their own, from conversations they read;
  // everyone sees the sample apps, which only an admin removes or renames
  { methods: ["GET", "POST"], path: /^\/api\/local-apps$/ },
  { methods: ["GET", "PATCH", "DELETE"], path: /^\/api\/local-apps\/la_[A-Za-z0-9_-]{16}$/ },
  { methods: ["GET"], path: /^\/api\/local-apps\/la_[A-Za-z0-9_-]{16}\/app$/ },
  // a Team Cloud's shared folder: every member reads and adds; the handler lets a member delete or rename only what they
  // uploaded (routes/team-files.ts); off a Team Cloud they answer 404
  { methods: ["GET"], path: /^\/api\/team-files(?:\/file)?$/ },
  { methods: ["PUT"], path: /^\/api\/team-files\/file$/ },
  { methods: ["POST"], path: /^\/api\/team-files\/(?:folder|rename|delete)$/ },
  // Skill Burgers: the routes check who may change which (a bot's own: its editors; every chat: an admin).
  { methods: ["GET", "POST"], path: /^\/api\/skill-burgers$/ },
  // A name is lowercase letters, digits and single hyphens (shared/skill-md.ts). This path is still percent-encoded while
  // the handler decodes it, so a rule spelled [^/]+ would let %2F stand for the separator that opens /paths, /fix and
  // /runs to a client session.
  { methods: ["GET", "PATCH", "DELETE"], path: SKILL_BURGER_NAME_PATH },
  { methods: ["POST"], path: SKILL_BURGER_PATHS_PATH },
  { methods: ["POST"], path: /^\/api\/skill-burger-summary$/ },
  // GitHub sign-in: a Team Cloud member's own only; anywhere else the handler takes the owner or an admin alone and never
  // answers with a token (routes/github-sign-in.ts)
  { methods: ["GET"], path: /^\/api\/github\/sign-in$/ },
  { methods: ["POST"], path: /^\/api\/github\/sign-in\/(?:start|cancel|token|sign-out)$/ },
  // Signed-in members on a self-hosted server in per-bot Local VM mode may view, wake, and take over their accessible
  // bot's isolated container desktop; shared/pool/VPS/cloud computers and anonymous chat-only pairings stay admin-only.
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/local-computer$/, feature: "perBotLocalVm", memberOnly: true },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/local-computer\/(?:start|screenshot|join)$/, feature: "perBotLocalVm", memberOnly: true },
  { methods: ["GET", "POST"], path: /^\/api\/bots\/[\w-]+\/computer\/control$/, feature: "perBotLocalVm", memberOnly: true },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/computer\/viewer-close$/, feature: "perBotLocalVm", memberOnly: true },
  { methods: ["GET"], path: /^\/api\/desktop-viewer\/local\/bot-[a-f0-9]{64}(?:\/websockify)?$/, feature: "perBotLocalVm", memberOnly: true },
];

export function requiredScope(
  method: string,
  path: string,
  features: { sharedComputers?: boolean; perBotLocalVm?: boolean } = {},
  member = false,
): Scope {
  const upper = method.toUpperCase();
  for (const rule of CLIENT_ALLOW) {
    if (rule.feature && features[rule.feature] !== true) continue;
    if (rule.memberOnly && !member) continue;
    if (rule.path.test(path) && rule.methods.includes(upper)) return "client";
  }
  return "admin";
}

// Security: a session of DmzBot, the Chrome extension (one bound to a copy's installation), is never admin anywhere,
// whatever role it records. It reaches what a paired chat device reaches and its own routes below, never a route that makes
// a code, a key, a sign-in or a lent computer, so nothing it opens outlives "remove DmzBot". Handlers see `["client"]`
// everywhere; the role its session records only says whose it is (a personal Cloud's owner's lines, cards and Chrome).
/** DmzBot's own routes beyond a chat device's: its browser link in the person's Chrome (whose handlers decide who may
 * link). */
export const DMZBOT_ROUTES: ReadonlyArray<{ methods: readonly string[]; path: RegExp }> = [
  { methods: ["POST"], path: /^\/api\/browser\/extension-link\/ticket$/ },
  { methods: ["GET"], path: /^\/api\/browser\/extension-link$/ },
];
/** A chat device's routes DmzBot never reaches: each makes a code, a sign-in or a link of its own (its member code is only
 * ever for its own copy: routes/member-code.ts). */
export const DMZBOT_NEVER: readonly RegExp[] = [
  /^\/api\/team\/phone-pairing$/, /^\/api\/shared-computers(?:\/|$)/, /^\/api\/phones\/self(?:\/|$)/,
  // A bot's API key: a credential of its own that would outlive removing DmzBot.
  /^\/api\/bots\/[\w-]+\/bot-api(?:\/|$)/,
];

export function dmzbotMayReach(method: string, path: string, features: { sharedComputers?: boolean; perBotLocalVm?: boolean } = {}, member = false): boolean {
  if (DMZBOT_ROUTES.some((rule) => rule.methods.includes(method.toUpperCase()) && rule.path.test(path))) return true;
  return !DMZBOT_NEVER.some((never) => never.test(path)) && requiredScope(method, path, features, member) === "client";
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
  /** The credential `dmzbot team apply|export --as` makes inside the container (2026-12-17-42). */
  operatorCredential?(token: string): (SessionRecord & { principal?: Principal }) | null;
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
  sessions: SessionRegistry;
  cookieName: string;
  streamPath: string;
  url: URL;
  /** Desktop capability over Electron's private child port: with it, every public loopback mutation must come through the desktop's web session. */
  loopbackMutationToken?: string;
  companionMutationToken?: string;
  features?: { sharedComputers?: boolean; perBotLocalVm?: boolean };
  /** Absent is `owner`; ignored while loopbackMutationToken is in force. */
  loopbackTrust?: LoopbackTrust;
  /** Under `service`: a per-launch secret from `dmzbot serve` over stdin (never env, which other children read); it opens only pairing codes. */
  cliOwnerToken?: string;
  /** resolveLoopbackTrust's `localBrowsers`: a development server lets this machine's browsers use loopback trust. */
  trustLocalBrowser?: boolean;
  /** Why a session made for one task may not make this request (a Team Cloud's sign-in that moves one bot in), else null. */
  restricted?(session: SessionRecord, method: string, path: string, url: URL): string | null;
  /** The sentence a person reads when their session lacks the scope for this request; null keeps the bare refusal. */
  scopeRefusal?(method: string, path: string): string | null;
  /** Server mode: whether an Authorization header is a live turn's bearer, for the internal routes of a bot. Absent: none is. */
  turnBearer?(header: string | string[] | undefined, method: string, path: string): boolean;
}

const CLI_OWNER_HEADER = "x-dmzbot-cli-owner";
const CLI_OWNER_ROUTE = /^\/api\/auth\/pairing$/;

const DESKTOP_OWNER_HEADER = "x-dmzbot-desktop-owner";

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
  // Shows the bots' USB phone: a WebSocket upgrade is a GET that a local process could send without an Origin.
  if (/^\/api\/usb-phones\/[^/]+\/stream$/.test(path)) return true;
  if (["GET", "HEAD", "OPTIONS"].includes(upper)) return false;
  // Internal routes carry their own per-boot authorization; pairing-code exchange is public (the one-time code is its authorization).
  return !path.startsWith("/api/internal/") &&
    path !== "/api/testing/internal-capability" &&
    path !== "/api/auth/pair" &&
    path !== "/api/pair";
}

function secureTokenMatch(actual: string | undefined, expected: string): boolean {
  if (!actual || !expected) return false;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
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
  // Without the gate, server mode refuses every session credential rather than fall back to local mode's.
  const serverMode = Boolean(identity) || readServerMode(process.env);
  // A bot's internal routes take the turn's bearer and nothing else: no session is looked at, nor where the request comes from.
  if (serverMode && findRoute(method, path)?.rule === "turn") {
    const verdict = judgeRoute(method, path, options.turnBearer?.(req.headers.authorization, method, path) ? { kind: "turn" } : { kind: "stranger" });
    // Security: whatever the table says, a turn's auth goes to no route but the internal ones.
    if (verdict.allow) return path.startsWith("/api/internal/") ? { auth: { kind: "turn" }, status: 401, error: "" } : deny(403, "forbidden");
    return verdict.status === 401 ? deny(401, "unauthorized") : denyRoute(verdict, method, path);
  }
  const cookies = parseCookies(headerValue(req.headers.cookie));
  const cookie = (serverMode ? cookies.get(IDENTITY_SESSION_COOKIE) : undefined) ?? cookies.get(options.cookieName);
  const ticket = path === options.streamPath ? options.url.searchParams.get("ticket") : null;
  let session: (SessionRecord & { principal?: Principal }) | null = null;
  let principal: Principal | undefined;
  let via: "bearer" | "cookie" | "ticket" | null = null;
  let changePasswordFirst = false;
  if (serverMode) {
    if (bearer?.startsWith("dmzt_") || bearer?.startsWith("dmz_sess_")) {
      session = identity?.scriptToken(bearer) ?? null;
      principal = session?.principal;
      via = "bearer";
    } else if (bearer?.startsWith("dmzo_")) {
      session = operatorChannel(req) ? identity?.operatorCredential?.(bearer) ?? null : null;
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
  } else if (bearer?.startsWith("dmz_sess_")) {
    session = options.sessions.authenticate(bearer);
    via = "bearer";
  } else if (ticket) {
    session = options.sessions.redeemStreamTicket(ticket);
    via = "ticket";
  } else if (cookie) {
    session = options.sessions.authenticate(cookie);
    via = "cookie";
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
    const member = Boolean(session.email?.trim());
    if (session.installation && !dmzbotMayReach(method, path, options.features ?? {}, member)) {
      return deny(403, options.scopeRefusal?.(method, path) ?? userError("serverError.auth.lacksScope", { scope: "admin" }));
    }
    if (serverMode) {
      // The table of permissions decides, before any handler runs. A session without a principal holds nothing.
      const verdict = judgeRoute(method, path, {
        kind: "person", permissions: principal?.permissions ?? new Set<Permission>(), credential: principal?.credential ?? (via === "bearer" ? "token" : "browser"),
      });
      if (!verdict.allow) return denyRoute(verdict, method, path);
    } else {
      const needed = session.installation ? "client" : requiredScope(method, path, options.features ?? {}, member);
      if (!session.scopes.includes(needed) && !(session.installation && session.scopes.includes("admin"))) {
        return deny(403, options.scopeRefusal?.(method, path) ?? userError("serverError.auth.lacksScope", { scope: needed }));
      }
    }
    // Redeeming a stream ticket does not renew: an unattended open stream must not keep a session alive.
    if (via !== "ticket") (serverMode ? identity! : options.sessions).renew(session.id);
    const scopes: readonly Scope[] = session.installation ? ["client"] : session.scopes;
    const auth: RequestAuth = { kind: "session", session, via, scopes, ...(principal ? { principal } : {}) };
    // The first judgement is the gate's own; a later caller with narrower options does not replace it.
    if (!admitted.has(req)) {
      admitted.set(req, { auth, again: () => resolveRequestAuth(req, options) });
      if (serverMode) onParsedBody(req, () => { requireSender(req, auth); return null; });
    }
    return { auth, status: 401, error: "" };
  }

  // A removed member's invalid credential must not fall back to loopback owner.
  if (via) {
    const presented = via === "bearer" ? bearer : via === "cookie" ? cookie : null;
    if (!presented) return deny(401, userError("serverError.auth.sessionExpired"));
    const code = serverMode ? identity?.sessionEnd(presented) ?? "session_unknown" : options.sessions.sessionEnd(presented);
    return { ...deny(401, userError(SESSION_END_KEYS[code])), code };
  }

  // Security invariant: in server mode where a request comes from gives it nothing, for every bot's shell is on this machine
  // too. A stranger has only to sign in; the server answers what is public, and what is off, by itself.
  if (serverMode || options.loopbackTrust === "none") return deny(401, userError("serverError.identity.signIn"));
  const proxied = isProxied(req);
  const loopback = !proxied && isLoopbackHost(headerValue(req.headers.host)) && isAllowedOrigin(headerValue(req.headers.origin));
  if (loopback) {
    const companionToken = headerValue(req.headers["x-dmzbot-companion-auth"]);
    if (companionToken && options.loopbackMutationToken !== undefined) {
      if (
        !secureTokenMatch(companionToken, options.companionMutationToken ?? "") ||
        req.headers["x-dmzbot-companion"] !== "1" ||
        !/^[\w-]{1,128}$/.test(headerValue(req.headers["x-dmzbot-companion-device"]) ?? "") ||
        (companionDenial({ path, method, authenticated: true }) && !isCompanionNotice(method, path))
      ) return deny(403, userError("serverError.auth.invalidCompanion"));
      return { auth: { kind: "loopback", scopes: LOOPBACK_SCOPES, companionDevice: headerValue(req.headers["x-dmzbot-companion-device"]) }, status: 401, error: "" };
    }
    const desktopOwner = options.loopbackMutationToken !== undefined &&
      secureTokenMatch(headerValue(req.headers[DESKTOP_OWNER_HEADER]), options.loopbackMutationToken) && fromOwnPage(req);
    if (fromBrowser(req) && !desktopOwner && !options.trustLocalBrowser) return deny(401, userError("serverError.auth.browserNotSignedIn"));
    if (options.loopbackMutationToken !== undefined && mutatingPublicRoute(method, path) && !desktopOwner) {
      return deny(403, userError("serverError.auth.desktopOrPaired"));
    }
    if (options.loopbackMutationToken === undefined && options.loopbackTrust === "service") {
      if (
        options.cliOwnerToken && CLI_OWNER_ROUTE.test(path) && ["GET", "POST"].includes(method.toUpperCase()) &&
        secureTokenMatch(headerValue(req.headers[CLI_OWNER_HEADER]), options.cliOwnerToken)
      ) {
        return { auth: { kind: "loopback", scopes: LOOPBACK_SCOPES }, status: 401, error: "" };
      }
      // On a shared server "local" includes every bot's shell: default deny outside SERVICE_ALLOW.
      if (!serviceAllowed(method, path)) {
        return deny(403, userError("serverError.auth.sharedServerServiceOnly"));
      }
      return { auth: { kind: "loopback", scopes: SERVICE_SCOPES, trust: "service" }, status: 401, error: "" };
    }
    const atThisComputer = req.headers["x-dmzbot-companion"] === undefined
      && (desktopOwner || (options.loopbackMutationToken === undefined && options.trustLocalBrowser === true && fromBrowser(req)));
    return {
      auth: {
        kind: "loopback", scopes: LOOPBACK_SCOPES,
        ...(desktopOwner && !fromBrowser(req) ? { desktopMain: true as const } : {}),
        ...(atThisComputer ? { desktopViewer: true as const } : {}),
      },
      status: 401, error: "",
    };
  }

  if (proxied) {
    return deny(403, userError("serverError.auth.proxyPair"));
  }
  if (!isLoopbackHost(headerValue(req.headers.host))) {
    return deny(403, userError("serverError.auth.loopbackPair"));
  }
  return deny(403, userError("serverError.auth.crossOrigin"));
}
