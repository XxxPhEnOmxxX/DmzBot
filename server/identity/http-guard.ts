// What every answer of a server in server mode carries, which changes are let in by where they come from, and the two
// cookies. HSTS belongs to the proxy in front.
import type { IncomingMessage, ServerResponse } from "node:http";

import { bearerToken, parseCookies } from "../request-auth.ts";
import { PAGE_HEADERS } from "../static-files.ts";
import { IDENTITY_DEVICE_COOKIE, IDENTITY_SESSION_COOKIE } from "./server-mode.ts";

export const PUBLIC_BODY_LIMIT = 8 * 1024;

const DEFAULTS = {
  // Minimal on purpose (decision of 2026-12-12): no default-src until the first working version maps the vulnerable surfaces.
  "content-security-policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  "referrer-policy": "same-origin",
} as const;

/** Sets server mode's policies as the default: a handler that sets its own keeps it, as those serving what people sent
 * do (a sandbox). The app's own pages are the exception, where `PAGE_HEADERS` gives way to them. Nothing is ever
 * sniffed, and no identity answer cached. */
export function applyIdentityHeaders(res: ServerResponse, path: string): void {
  const forced: Record<string, string> = { "x-content-type-options": "nosniff", ...(path.startsWith("/api/identity/") ? { "cache-control": "no-store" } : {}) };
  for (const [name, value] of Object.entries({ ...DEFAULTS, ...forced })) res.setHeader(name, value);
  const write = res.writeHead.bind(res) as (...args: unknown[]) => ServerResponse;
  res.writeHead = ((...args: unknown[]) => {
    const given = args.at(-1);
    if (args.length > 1 && given && typeof given === "object" && !Array.isArray(given)) {
      const headers: Record<string, unknown> = { ...given };
      if (headers["content-security-policy"] === PAGE_HEADERS["content-security-policy"]) {
        delete headers["content-security-policy"];
        delete headers["referrer-policy"];
      }
      args[args.length - 1] = { ...headers, ...forced };
    }
    return write(...args);
  }) as ServerResponse["writeHead"];
}

const header = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim().toLowerCase();

/** True when a change may not be taken from where this request comes. It binds the identity routes and every request
 * a session cookie would authenticate: each needs our own Origin, and Sec-Fetch-Site same-origin where the browser
 * sends it. A script token is not sent by a browser on its own, so it needs neither. */
export function foreignChange(req: IncomingMessage, path: string, publicUrl: string): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes((req.method ?? "GET").toUpperCase())) return false;
  const ours = path.startsWith("/api/identity/") || path === "/api/auth/logout" || parseCookies(req.headers.cookie).has(IDENTITY_SESSION_COOKIE);
  if (!ours || bearerToken(req.headers.authorization)?.startsWith("dmzt_")) return false;
  const site = header(req.headers["sec-fetch-site"]);
  return header(req.headers.origin) !== new URL(publicUrl).origin || (site !== undefined && site !== "same-origin");
}

const cookie = (name: string, value: string, maxAgeSeconds: number) =>
  `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;

export const sessionCookie = (token: string, maxAgeSeconds: number): string => cookie(IDENTITY_SESSION_COOKIE, token, maxAgeSeconds);
export const deviceCookie = (token: string, maxAgeSeconds: number): string => cookie(IDENTITY_DEVICE_COOKIE, token, maxAgeSeconds);
export const clearedSessionCookie = (): string => cookie(IDENTITY_SESSION_COOKIE, "", 0);
