import { rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";

import { BOT_HELD_CODE } from "../shared/bot-limit.ts";
import { errorReply } from "./host/error-reply.ts";
import { parseJson, type JsonValue } from "./schema.ts";
import type { WebhookManager } from "./webhooks.ts";
import { holdBodyDeadline } from "./body-deadline.ts";
import { IDLE_HTTP_SERVER } from "./due-timer.ts";
import { openEdgeSocket } from "./edge-socket.ts";

export const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;
const statusErrorSchema = z.object({ status: z.number().int().optional() });
const heldErrorSchema = z.object({ code: z.literal(BOT_HELD_CODE) });
const serverAddressSchema = z.object({ port: z.number().int().min(1).max(65_535) });

export interface WebhookIngress {
  server: Server;
  /** The same receiver on a Unix socket (DMZ_WEBHOOK_SOCKET), for a proxy in another container: the compose files' Caddy. */
  socketServer?: Server;
  host: string;
  port: number;
  baseUrl: string;
}

export function json(res: ServerResponse, status: number, body: JsonValue): void {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

/** The body's text, for a receiver that does not check a signature over its bytes. */
export async function readRawBody(req: IncomingMessage, maxBytes = MAX_WEBHOOK_BODY_BYTES): Promise<string> {
  return (await readRawBytes(req, maxBytes)).toString("utf8");
}

/** The body's original bytes, which a signature is checked over. */
export async function readRawBytes(req: IncomingMessage, maxBytes = MAX_WEBHOOK_BODY_BYTES): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  try {
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > maxBytes) {
        throw Object.assign(new Error("Webhook body is too large"), { status: 413 });
      }
      chunks.push(buffer);
    }
  } catch (error) {
    const parsed = statusErrorSchema.safeParse(error);
    if (parsed.success && parsed.data.status === 413) throw error;
    throw Object.assign(new Error("Could not read webhook body"), { status: 400 });
  }
  return Buffer.concat(chunks, bytes);
}

function parsePayload(raw: string, contentType: string): JsonValue {
  if (!raw) return {};
  if (contentType.includes("application/json") || contentType.includes("+json")) {
    try {
      return parseJson(raw);
    } catch {
      throw Object.assign(new Error("Invalid JSON webhook body"), { status: 400 });
    }
  }
  if (contentType.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(raw));
  }
  return raw;
}

export function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

export function bearerSecret(req: IncomingMessage): string {
  const authorization = header(req, "authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || header(req, "x-dmzbot-secret")?.trim() || "";
}

function deliveryId(req: IncomingMessage): string | undefined {
  return (
    header(req, "idempotency-key") ??
    header(req, "x-webhook-id") ??
    header(req, "x-github-delivery") ??
    header(req, "webhook-id")
  )?.trim() || undefined;
}

function eventName(req: IncomingMessage): string | undefined {
  return (
    header(req, "x-github-event") ??
    header(req, "x-webhook-event") ??
    header(req, "x-event-type") ??
    header(req, "ce-type")
  )?.trim() || undefined;
}

/** Another public door on this receiver (a bot's API): true when it answered the request. */
export type IngressDoor = (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<boolean>;

/** The largest body any door of this receiver takes: an image sent to a bot's API. */
export const MAX_DOOR_BODY_BYTES = Math.ceil(5 * 1024 * 1024 / 3) * 4 + 128 * 1024;
/** The largest call a channel's service makes (messengers/calls.ts), and the time it has besides that of its size: less than
 * the others, for nobody proved it while it comes, and few come at once. */
export const MAX_CALL_BODY_BYTES = 3 * 1024 * 1024;
const CALL_BODY_MS = 10_000;
/** Requests whose body is still arriving, over the whole receiver: its port and its socket, every webhook and every door. */
export const MAX_BODIES_ARRIVING = 64;

export function createWebhookIngressHandler(manager: WebhookManager, door?: IngressDoor, bodyDeadlineMs?: number) {
  let arriving = 0;
  /** False when it answered: too many bodies are arriving. The place is given back once the body is here or the request is over. */
  const takesBody = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (req.headers["transfer-encoding"] === undefined && !(Number(req.headers["content-length"] ?? 0) > 0)) return true;
    if (arriving >= MAX_BODIES_ARRIVING) {
      res.setHeader("retry-after", "1");
      res.setHeader("connection", "close");
      json(res, 503, { error: "Too many requests at once. Try again shortly." });
      return false;
    }
    arriving += 1;
    let here = true;
    const leave = () => { if (here) { here = false; arriving -= 1; } };
    req.once("end", leave);
    req.once("close", leave);
    const [, kind] = /^\/hooks\/(wh|ch|mg)_/.exec(req.url ?? "") ?? [];
    if (kind === "mg") holdBodyDeadline(req, res, bodyDeadlineMs ?? CALL_BODY_MS, MAX_CALL_BODY_BYTES);
    else holdBodyDeadline(req, res, bodyDeadlineMs, kind ? MAX_WEBHOOK_BODY_BYTES : MAX_DOOR_BODY_BYTES);
    return true;
  };
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (!takesBody(req, res)) return;
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      return json(res, 400, { error: "Invalid request URL" });
    }
    if (req.method === "GET" && url.pathname === "/health") {
      return json(res, 200, { app: "dmzbot-webhooks", ready: true });
    }
    if (door && await door(req, res, url)) return;
    const match = url.pathname.match(/^\/hooks\/(wh_[A-Za-z0-9_-]+)(?:\/([^/]+))?$/);
    if (!match) return json(res, 404, { error: "Unknown webhook endpoint" });
    if (req.method !== "POST") return json(res, 405, { error: "Webhooks accept POST requests" });

    const github = match[2] === "github";
    const metadata = {
      contentType: header(req, "content-type"),
      eventName: github ? header(req, "x-github-event")?.trim() : eventName(req),
      deliveryId: github ? header(req, "x-github-delivery")?.trim() : deliveryId(req),
    };
    let authenticated = false;
    try {
      let secret = "";
      let raw: Buffer | undefined;
      let secretUnavailable = false;
      if (github) {
        const signature = header(req, "x-hub-signature-256");
        if (metadata.deliveryId && metadata.eventName && signature && /^sha256=[a-f0-9]{64}$/.test(signature)) {
          raw = await readRawBytes(req);
          const verified = manager.githubSecret(match[1], signature, raw);
          if (verified && "secret" in verified) secret = verified.secret;
          secretUnavailable = Boolean(verified && "unavailable" in verified);
        }
      } else {
        try {
          secret = (match[2] ? decodeURIComponent(match[2]) : "") || bearerSecret(req);
        } catch {
        }
      }
      if (!manager.authorize(match[1], secret)) {
        if (!github || secretUnavailable) manager.recordUnauthorized(match[1], metadata, secretUnavailable);
        return json(res, 401, { error: "Invalid webhook URL or secret" });
      }
      authenticated = true;
      raw ??= await readRawBytes(req);
      const contentType = header(req, "content-type")?.split(";")[0]?.trim().toLowerCase() ?? "text/plain";
      const payload = parsePayload(raw.toString("utf8"), contentType);
      const result = await manager.receive(match[1], secret, {
        ...metadata,
        payload,
        contentType,
        userAgent: header(req, "user-agent"),
      });
      return json(res, 202, { accepted: true, ...result });
    } catch (error) {
      const parsedError = statusErrorSchema.safeParse(error);
      const status = parsedError.success ? parsedError.data.status ?? 500 : 500;
      const message = error instanceof Error ? error.message : String(error);
      if (authenticated && (status === 400 || status === 413)) {
        manager.recordRejected(match[1], status, message, metadata);
      }
      // Nobody worded a failure with no status, and the sender is outside: it gets the fixed phrase, the log gets the rest.
      if (!parsedError.success || parsedError.data.status === undefined) {
        const failure = errorReply(error, { method: req.method ?? "POST", path: url.pathname });
        return json(res, failure.status, failure.body as JsonValue);
      }
      return json(res, status, { error: message, ...heldErrorSchema.safeParse(error).data });
    }
  };
}

export function advertisedWebhookBase(raw: string): string {
  let parsed: URL | undefined;
  try {
    parsed = new URL(raw);
  } catch {
    parsed = undefined;
  }
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    throw new Error(
      `webhook public base URL must be an absolute http(s) URL such as https://bots.example.com, got "${raw}"`,
    );
  }
  return raw.replace(/\/+$/, "");
}

/** A TCP port on `host`, or a Unix socket's path when `host` is omitted. */
function listenOn(server: Server, where: number | string, host?: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    const listening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    if (typeof where === "number") server.listen(where, host, listening);
    else server.listen(where, listening);
  });
}

export async function listenWebhookIngress(
  manager: WebhookManager,
  options: { host?: string; port: number; socketPath?: string; publicBaseUrl?: string; door?: IngressDoor; bodyDeadlineMs?: number },
): Promise<WebhookIngress> {
  const host = options.host ?? "127.0.0.1";
  const advertised = options.publicBaseUrl === undefined ? undefined : advertisedWebhookBase(options.publicBaseUrl);
  const handle = createWebhookIngressHandler(manager, options.door, options.bodyDeadlineMs);
  const receive = (req: IncomingMessage, res: ServerResponse) => {
    handle(req, res).catch((error: unknown) => {
      console.error("webhooks: receiver failed", error);
      if (res.headersSent) res.destroy();
      else json(res, 500, { error: "Webhook receiver failed" });
    });
  };
  const server = createServer(IDLE_HTTP_SERVER, receive);
  await listenOn(server, options.port, host);
  const address = serverAddressSchema.safeParse(server.address());
  if (!address.success) {
    server.close();
    throw new Error("Webhook receiver did not get a TCP address");
  }
  let socketServer: Server | undefined;
  if (options.socketPath) {
    // A socket left by a server that stopped without closing it would refuse the listen.
    if (process.platform !== "win32") rmSync(options.socketPath, { force: true });
    socketServer = createServer(IDLE_HTTP_SERVER, receive);
    try {
      await listenOn(socketServer, options.socketPath);
      // Open to every user: the VM's Caddy runs as its own.
      openEdgeSocket(options.socketPath);
    } catch (error) {
      server.close();
      throw error;
    }
  }
  return {
    server,
    ...(socketServer ? { socketServer } : {}),
    host,
    port: address.data.port,
    baseUrl: advertised ?? `http://${host}:${address.data.port}`,
  };
}

export function webhookCredential(baseUrl: string, endpointId: string, secret: string) {
  const endpointUrl = `${baseUrl.replace(/\/$/, "")}/hooks/${endpointId}`;
  return {
    endpointUrl,
    secret,
    url: `${endpointUrl}/${encodeURIComponent(secret)}`,
  };
}
