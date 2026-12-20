// The box's way to the internet: an HTTP proxy (CONNECT for TLS, absolute-URI for plain HTTP) on a unix socket that a
// loopback port inside the box is bridged to. Like the browser's SOCKS gate (server/browser/egress/gate.ts) it resolves
// names itself and connects only to public addresses, so a bot's shell reaches neither this server's loopback routes,
// the local network, the cloud metadata service nor Fly's private network, whatever name it uses.
// Security: a site a team's admin listed for a network connector (server/network-connectors.ts) goes down that connector
// before any name is resolved here, and never anywhere else: while the connector is away it is refused, not sent out to
// the internet, where the same name could be someone else's. In server mode the connectors are off: no site goes down
// one, and every address is checked against the fixed blocks (server/safe-fetch.ts) before any other decision. Then the
// agents' network policy (server/agent-network/policy.ts) decides, for the process its Proxy-Authorization names.
// Security: that header carries the process's broker token; it is never sent on, logged nor recorded.
import { createServer, request as httpRequest, type ClientRequest, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { duplexPair, type Duplex } from "node:stream";

import type { LinkOpened, LinkStream } from "../device-links.ts";
import { connectChecked, resolveTarget, type ResolvedAddress } from "../browser/egress/gate.ts";
import { refusalFor, type EgressRules } from "../browser/egress/policy.ts";
import { guardedHandler } from "./broker-headers.ts";
import type { NetworkRoute } from "../network-route.ts";
import { checkAgentConnection, type AgentNetworkSource } from "../agent-network/policy.ts";
import { isFixedBlock } from "../safe-fetch.ts";

export interface EgressGateOptions {
  socketPath: string;
  /** Why `target` is refused, or null; the default is the Cloud policy: public addresses only. */
  decide?(target: { host: string; port: number }, addresses: readonly ResolvedAddress[]): Promise<string | null>;
  resolve?(host: string): Promise<ResolvedAddress[]>;
  onRefusal?(target: { host: string; port: number }, reason: string): void;
  /** How long a CONNECT waits for the destination to answer before a 502. */
  connectTimeoutMs?: number;
  /** The team's own network, for the sites its admins listed; null for every other site. Never asked with `fixedBlocks`. */
  upstream?(target: { host: string; port: number }): NetworkRoute | null;
  /** Server mode (always): every resolved address is checked against the fixed blocks before `decide`, so no
   * decision opens them, and the network connectors are never asked. */
  fixedBlocks?: boolean;
  /** Which addresses the fixed blocks close: isFixedBlock unless a test passes its own. */
  blocked?(address: string): boolean;
  /** Server mode: the bot and conversation of a process token (CredentialBroker.identify). */
  identify?(token: string): { botId: string | null; threadId: string | null } | null;
  /** Server mode: the agents' network, read at each new connection. Given, a connection whose Proxy-Authorization holds
   * no live process token of a bot is refused before its name is looked up, and every one is refused while this answers
   * null. Not given by the box's own self-check. */
  agentNetwork?(): BoxAgentNetwork | null;
}

/** What server/index.ts gives the box for the agents' network (2026-12-13-05's minimal wiring, then 2026-12-14-28): the
 * policy and who asked a conversation. */
export interface BoxAgentNetwork {
  source: AgentNetworkSource;
  personOf(threadId: string): string | null;
}

/** The process token in a `Basic` Proxy-Authorization (`dmz:<token>` in the proxy address), or null. */
function proxyToken(header: string | string[] | undefined): string | null {
  const match = typeof header === "string" ? /^Basic\s+([A-Za-z0-9+/]+={0,2})$/i.exec(header.trim()) : null;
  if (!match) return null;
  const decoded = Buffer.from(match[1]!, "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  return colon < 0 ? null : decoded.slice(colon + 1);
}

const CONNECT_TIMEOUT_MS = 20_000;

export interface BoxEgressGate {
  socketPath: string;
  refused: number;
  close(): Promise<void>;
}

/** The box's rules: nothing on this machine, nothing private, nothing reserved; only the public internet. The fixed
 * blocks, as the bots' browser has them, also where the box's own self-check asks these rules alone. */
export const BOX_EGRESS_RULES: EgressRules = {
  host: "server",
  ownPort: () => true,
  botPort: async () => false,
  localNetwork: false,
  allowed: () => false,
  fixedBlocks: true,
};

export const boxRefusal = (target: { host: string; port: number }, addresses: readonly ResolvedAddress[]) => refusalFor(target, addresses, BOX_EGRESS_RULES);

const HOP_BY_HOP = new Set(["proxy-connection", "proxy-authorization", "connection", "keep-alive", "transfer-encoding", "te", "trailer", "upgrade"]);

/** Why a listed site was not reached through its connector, as the answer's status and one line. */
function unreached(name: string, opened: Exclude<LinkOpened, LinkStream>): [number, string] {
  if ("refused" in opened) return [403, `The "${name}" network connector doesn't allow this site in its own list.`];
  if ("failed" in opened) return [502, `The "${name}" network connector could not connect to this site inside its network (${opened.failed}).`];
  return [503, `The "${name}" network connector is offline, so this site inside the team's network can't be reached now.`];
}

function parseConnectTarget(raw: string | undefined): { host: string; port: number } | null {
  if (!raw) return null;
  const match = /^\[([^\]]+)\]:(\d{1,5})$/.exec(raw) ?? /^([^:]+):(\d{1,5})$/.exec(raw);
  if (!match) return null;
  const port = Number(match[2]);
  if (port < 1 || port > 65_535 || /[\s/?#@\\%]/.test(match[1]!)) return null;
  // The host as the plain-HTTP path reads it (a URL's): an address written another way (`10.1.010.3`, `0x0a.1.2.3`, a
  // trailing dot) is the address a resolver would reach, so it is routed and checked as that address, not as typed.
  try {
    return { host: new URL(`http://${match[1]!.includes(":") ? `[${match[1]}]` : match[1]}/`).hostname.replace(/^\[|\]$/g, ""), port };
  } catch {
    return null;
  }
}

export function openBoxEgressGate(options: EgressGateOptions): Promise<BoxEgressGate> {
  const decide = options.decide ?? boxRefusal;
  const resolve = options.resolve ?? resolveTarget;
  const blocked = options.fixedBlocks ? options.blocked ?? ((address: string) => isFixedBlock(address)) : null;
  const upstreamOf = (target: { host: string; port: number }) => (blocked ? null : options.upstream?.(target) ?? null);
  const sockets = new Set<Socket | Duplex | ClientRequest>();
  const track = <T extends Socket | Duplex | ClientRequest>(socket: T): T => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    return socket;
  };
  const gate = { socketPath: options.socketPath, refused: 0 } as BoxEgressGate;
  const refuse = (target: { host: string; port: number }, reason: string) => {
    gate.refused += 1;
    options.onRefusal?.(target, reason);
  };
  type Governed = { network: BoxAgentNetwork; who: { bot: string; person: string | null } };
  /** Server mode: who opened the connection and the network it is under, or why it is refused before anything else. */
  const governed = (target: { host: string; port: number }, header: string | string[] | undefined): Governed | { refused: string } | null => {
    if (!options.agentNetwork) return null;
    const token = proxyToken(header);
    const identity = token ? options.identify?.(token) ?? null : null;
    if (!identity?.botId) { refuse(target, "no-identity"); return { refused: "no-identity" }; }
    const network = options.agentNetwork();
    if (!network) { refuse(target, "no-policy"); return { refused: "no-policy" }; }
    let person: string | null = null;
    try { person = identity.threadId ? network.personOf(identity.threadId) : null; } catch {}
    return { network, who: { bot: identity.botId, person } };
  };
  const check = async (target: { host: string; port: number }, under: Governed | null): Promise<{ addresses: ResolvedAddress[]; reached(): void } | { refused: string } | { unresolved: true }> => {
    const addresses = await resolve(target.host);
    if (!addresses.length) return { unresolved: true };
    if (blocked && addresses.some(({ address }) => blocked(address))) { refuse(target, "fixed-block"); return { refused: "fixed-block" }; }
    const refusal = await decide(target, addresses).catch(() => "error");
    if (refusal !== null) { refuse(target, refusal); return { refused: refusal }; }
    if (!under) return { addresses, reached: () => {} };
    const admitted = checkAgentConnection(target, under.who, under.network.source);
    if (!admitted.allow) { refuse(target, admitted.reason); return { refused: admitted.reason }; }
    return { addresses, reached: admitted.reached };
  };
  const pinnedLookup = (addresses: ResolvedAddress[]) => (_host: string, lookupOptions: { all?: boolean }, callback: (...args: any[]) => void) =>
    lookupOptions.all ? callback(null, addresses) : callback(null, addresses[0]!.address, addresses[0]!.family);

  const server: Server = createServer(guardedHandler("box network gate", async (req: IncomingMessage, res: ServerResponse) => {
    let url: URL;
    try {
      url = new URL(req.url ?? "");
      if (url.protocol !== "http:") throw new Error();
    } catch {
      res.writeHead(400, { "content-type": "text/plain" }).end("The box's network gate takes absolute http:// URLs or CONNECT.\n");
      return;
    }
    const target = { host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port || 80) };
    const under = governed(target, req.headers["proxy-authorization"]);
    if (under && "refused" in under) { res.writeHead(403, { "content-type": "text/plain" }).end(`Blocked by the box's network gate: ${under.refused}.\n`); return; }
    const through = upstreamOf(target);
    if (through) {
      const opened = await through.open(target).catch((): LinkOpened => ({ gone: true }));
      if (req.socket.destroyed) { if ("join" in opened) opened.cancel(); return; }
      if (!("join" in opened)) { const [status, line] = unreached(through.name, opened); res.writeHead(status, { "content-type": "text/plain" }).end(`${line}\n`); return; }
      const [mine, theirs] = duplexPair();
      opened.join(theirs);
      const headers: Record<string, string | string[]> = {};
      for (const [name, value] of Object.entries(req.headers)) if (value !== undefined && !HOP_BY_HOP.has(name)) headers[name] = value;
      const upstream = track(httpRequest({ host: target.host, port: target.port, method: req.method, path: `${url.pathname}${url.search}`, headers, agent: false, createConnection: () => mine }, (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      }));
      res.on("close", () => { if (!res.writableFinished) upstream.destroy(); });
      upstream.on("error", () => { if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" }).end("The connection failed.\n"); else res.destroy(); });
      req.pipe(upstream);
      return;
    }
    const verdict = await check(target, under);
    if (req.socket.destroyed) return;
    if ("refused" in verdict) { res.writeHead(403, { "content-type": "text/plain" }).end(`Blocked by the box's network gate: ${verdict.refused}.\n`); return; }
    if ("unresolved" in verdict) { res.writeHead(502, { "content-type": "text/plain" }).end("The name could not be resolved.\n"); return; }
    const headers: Record<string, string | string[]> = {};
    for (const [name, value] of Object.entries(req.headers)) if (value !== undefined && !HOP_BY_HOP.has(name)) headers[name] = value;
    const upstream = track(httpRequest({
      host: target.host, port: target.port, method: req.method, path: `${url.pathname}${url.search}`, headers,
      lookup: pinnedLookup(verdict.addresses) as never,
    }, (answer) => {
      verdict.reached();
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    }));
    res.on("close", () => { if (!res.writableFinished) upstream.destroy(); });
    upstream.on("error", () => { if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" }).end("The connection failed.\n"); else res.destroy(); });
    req.pipe(upstream);
  }));
  server.on("connection", track);
  server.on("connect", async (req: IncomingMessage, client: Duplex, head: Buffer) => {
    const target = parseConnectTarget(req.url);
    if (!target) { client.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n"); return; }
    const under = governed(target, req.headers["proxy-authorization"]);
    if (under && "refused" in under) { client.end(`HTTP/1.1 403 Forbidden\r\nX-Dmz-Blocked: ${under.refused}\r\nConnection: close\r\n\r\n`); return; }
    const through = upstreamOf(target);
    if (through) {
      const opened = await through.open(target).catch((): LinkOpened => ({ gone: true }));
      if (client.destroyed) { if ("join" in opened) opened.cancel(); return; }
      if (!("join" in opened)) {
        const [status, line] = unreached(through.name, opened);
        client.end(`HTTP/1.1 ${status} ${status === 403 ? "Forbidden" : status === 503 ? "Service Unavailable" : "Bad Gateway"}\r\nX-Dmz-Network: ${encodeURIComponent(line)}\r\nConnection: close\r\n\r\n`);
        return;
      }
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      opened.join(client, head.length ? [head] : []);
      return;
    }
    const verdict = await check(target, under);
    if (client.destroyed) return;
    if ("refused" in verdict) { client.end(`HTTP/1.1 403 Forbidden\r\nX-Dmz-Blocked: ${verdict.refused}\r\nConnection: close\r\n\r\n`); return; }
    if ("unresolved" in verdict) { client.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n"); return; }
    // Every checked address gets its own attempt, and one that never answers ends with a 502 the caller can retry.
    let upstream: Socket;
    try {
      upstream = await connectChecked(target.port, verdict.addresses, track, client, undefined, options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS);
    } catch {
      if (!client.destroyed) client.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
      return;
    }
    if (client.destroyed) { upstream.destroy(); return; }
    verdict.reached();
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head.length) upstream.write(head);
    upstream.pipe(client);
    client.pipe(upstream);
    upstream.on("close", () => client.destroy());
    client.on("close", () => upstream.destroy());
  });
  return new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(options.socketPath, () => {
      server.off("error", fail);
      server.on("error", () => {});
      gate.close = () => new Promise<void>((closed) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => closed());
      });
      done(gate);
    });
  });
}
