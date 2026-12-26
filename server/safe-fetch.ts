// The fixed blocks of server mode (the only mode): an agent, and a fetch the server makes for content from outside,
// never reaches this machine, a private network, a link-local address, a cloud's metadata service or a reserved address,
// whatever a policy, a switch or an allow-list says.
// Security invariant of safeFetch: every name is resolved here, every address it has checked, and the connection pinned
// to the checked address, so neither a name that points at a blocked address, nor a redirect to one, nor a DNS rebind
// between the check and the connection reaches it. Every redirect is checked the same way.
import { lookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type BlockList, type LookupFunction } from "node:net";
import { Readable } from "node:stream";

import { addressClass, ownAddresses } from "../shared/egress-addresses.mjs";
import { released } from "./internal-addresses.ts";

/** The `code` of the cause of a safeFetch refused by the fixed blocks: like ENOTFOUND, the request never left. */
export const FIXED_BLOCK_CODE = "DMZ_FIXED_BLOCK";
/** Whether a failed fetch was refused by the fixed blocks, before anything was sent. */
export const isFixedBlockError = (error: unknown): boolean => (error as { cause?: { code?: unknown } } | null)?.cause?.code === FIXED_BLOCK_CODE;

const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** What still goes along on a redirect to another origin: no credential, whatever its header is called. */
export const CROSS_ORIGIN_HEADERS: ReadonlySet<string> = new Set(["accept", "accept-language", "content-language", "content-type", "user-agent"]);

/** Whether `address` is closed by the fixed blocks: anything but a public address that is not this machine's own.
 * IPv4-mapped, NAT64, IPv4-translated and 6to4 addresses are judged by the IPv4 address they carry; a name is never an address. */
export function isFixedBlock(address: string, own: BlockList = ownAddresses()): boolean {
  return addressClass(address, own) !== "public";
}

/** The address a server that may be released is configured at now, read at each connection, and the one list of released
 * addresses that may open it (server/postiz/release.ts). */
export type Connector = (() => string | null) & { readonly use: "apps" | "mcp"; readonly signIn?: true };

/** A connector on `use`, at the address `address` answers. */
export const connectorOn = (use: Connector["use"], address: () => string | null): Connector => Object.assign(address, { use });

/** The same server's sign-in requests (discovery, authorization, token, refresh), whose authorization server may live
 * at another internal address: an MCP server's also reach any address released under MCP servers. Never for its calls. */
export const forSignIn = (connector: Connector | undefined): Connector | undefined =>
  connector?.use === "mcp" ? Object.assign(() => connector(), { use: connector.use, signIn: true as const }) : connector;

/** Security: whether the connector's list opens the fixed blocks for this request: only at the scheme, host and port it
 * is configured at, so a redirect anywhere else stays closed; a sign-in's (forSignIn) at any address on the list. */
export function connectorReleases(connector: Connector | undefined, url: URL, addresses: readonly ResolvedAddress[]): boolean {
  const configured = connector?.();
  if (!configured || !URL.canParse(configured) || (!connector!.signIn && new URL(configured).origin !== url.origin)) return false;
  const scheme = url.protocol === "https:" ? "https" : "http";
  return released(connector!.use, { scheme, host: url.hostname, port: Number(url.port) || (scheme === "https" ? 443 : 80) }, addresses.map(({ address }) => address));
}

/** Security: whether an administrator released this exact address, asked at every hop with what the name resolved to. */
export type Release = (url: URL, addresses: readonly ResolvedAddress[]) => boolean;

/** A caller's own say on each hop, after the blocks: it can only refuse, by throwing. A name with no address comes too. */
export type Admit = (url: URL, addresses: readonly ResolvedAddress[]) => void;

export type SafeFetchInit = RequestInit & { maxRedirects?: number; connector?: Connector; release?: Release; admit?: Admit };
export type SafeFetch = (input: string | URL | Request, init?: SafeFetchInit) => Promise<Response>;

export interface SafeFetchOptions {
  /** How a name is looked up: as the gates do unless a test passes its own. */
  resolve?(host: string): Promise<ResolvedAddress[]>;
  /** Which addresses the fixed blocks close: isFixedBlock unless a test passes its own. */
  isBlocked?(address: string): boolean;
}

export interface ResolvedAddress { address: string; family: number }

/** Every address a name has, `localhost` names as loopback (RFC 6761); none when it resolves nowhere. Kept free of the
 * browser gate's imports: mcp-http.ts, which uses this, is also bundled into the remote MCP proxy. */
export async function resolveName(host: string): Promise<ResolvedAddress[]> {
  if (/^(?:[^.]+\.)*localhost\.?$/i.test(host)) return [{ address: "127.0.0.1", family: 4 }, { address: "::1", family: 6 }];
  return lookup(host, { all: true, verbatim: true }).catch(() => []);
}

/** A failure as fetch reports one: a TypeError whose cause carries the code. */
const failed = (message: string, code: string): TypeError => new TypeError("fetch failed", { cause: Object.assign(new Error(message), { code }) });

const pinned = (addresses: readonly ResolvedAddress[]): LookupFunction => (_host, options, callback) =>
  options.all ? callback(null, addresses.map(({ address, family }) => ({ address, family }))) : callback(null, addresses[0]!.address, addresses[0]!.family);

function responseOf(answer: IncomingMessage, method: string, url: URL, redirected: boolean): Response {
  const status = answer.statusCode ?? 502;
  const headers = new Headers();
  for (const [name, value] of Object.entries(answer.headers)) for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) headers.append(name, one);
  const empty = method === "HEAD" || status === 204 || status === 205 || status === 304;
  if (empty) answer.resume();
  const response = new Response(empty ? null : (Readable.toWeb(answer) as ReadableStream<Uint8Array>), { status, statusText: answer.statusMessage, headers });
  Object.defineProperties(response, { url: { value: url.href }, redirected: { value: redirected } });
  return response;
}

export function createSafeFetch(options: SafeFetchOptions = {}): SafeFetch {
  const resolve = options.resolve ?? resolveName;
  const isBlocked = options.isBlocked ?? ((address: string) => isFixedBlock(address));

  const checked = async (url: URL, { connector, release, admit }: SafeFetchInit): Promise<ResolvedAddress[]> => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const literal = isIP(host);
    const addresses = literal ? [{ address: host, family: literal }] : await resolve(host);
    if (!addresses.length) {
      admit?.(url, addresses);
      throw failed(`${host} could not be found.`, "ENOTFOUND");
    }
    if (addresses.some(({ address }) => isBlocked(address)) && !release?.(url, addresses) && !connectorReleases(connector, url, addresses)) throw failed(`${host} is on this machine, a private network or a reserved address, which server mode never reaches.`, FIXED_BLOCK_CODE);
    admit?.(url, addresses);
    return addresses;
  };

  const send = (url: URL, addresses: readonly ResolvedAddress[], method: string, headers: Headers, body: Buffer | undefined, signal: AbortSignal | undefined) =>
    new Promise<IncomingMessage>((done, fail) => {
      const outgoing: OutgoingHttpHeaders = {};
      headers.forEach((value, name) => { outgoing[name] = value; });
      if (body) outgoing["content-length"] = String(body.length);
      const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, { method, headers: outgoing, lookup: pinned(addresses), agent: false, ...(signal ? { signal } : {}) }, done);
      request.on("error", (error) => fail(signal?.aborted ? signal.reason : new TypeError("fetch failed", { cause: error })));
      request.end(body);
    });

  return async (input, init = {}) => {
    const source = input instanceof Request ? input : null;
    let url = new URL(source ? source.url : String(input));
    let method = (init.method ?? source?.method ?? "GET").toUpperCase();
    let headers = new Headers(init.headers ?? source?.headers);
    const signal = init.signal ?? source?.signal ?? undefined;
    const given = init.body ?? (source?.body ? await source.arrayBuffer() : undefined);
    let body: Buffer | undefined;
    if (given != null) {
      const prepared = new Response(given);
      body = Buffer.from(await prepared.arrayBuffer());
      const type = prepared.headers.get("content-type");
      if (type && !headers.has("content-type")) headers.set("content-type", type);
    }
    const maxRedirects = init.maxRedirects ?? MAX_REDIRECTS;
    for (let hop = 0; ; hop++) {
      signal?.throwIfAborted();
      if (url.protocol !== "http:" && url.protocol !== "https:") throw failed("Only http and https addresses are fetched.", "ERR_INVALID_PROTOCOL");
      if (url.username || url.password) throw new TypeError("Request cannot be constructed from a URL that includes credentials.");
      const answer = await send(url, await checked(url, init), method, headers, body, signal);
      const status = answer.statusCode ?? 0;
      const location = REDIRECTS.has(status) ? answer.headers.location : undefined;
      if (!location || init.redirect === "manual") return responseOf(answer, method, url, hop > 0);
      answer.resume();
      if (init.redirect === "error") throw failed("The address redirected, which this request does not follow.", "ERR_REDIRECT");
      if (hop >= maxRedirects) throw failed(`Stopped after ${maxRedirects} redirects.`, "ERR_TOO_MANY_REDIRECTS");
      const next = new URL(location, url);
      // Credentials never follow a redirect to another origin, whatever the header holding one is called.
      if (next.origin !== url.origin) headers = new Headers([...headers].filter(([name]) => CROSS_ORIGIN_HEADERS.has(name)));
      if (status === 303 ? method !== "HEAD" : (status === 301 || status === 302) && method === "POST") {
        method = "GET";
        body = undefined;
        headers.delete("content-type");
        headers.delete("content-length");
      }
      url = next;
    }
  };
}

/** The server's fetch for content from outside in server mode. */
export const safeFetch: SafeFetch = createSafeFetch();

/** serverFetch for a connector's requests: in server mode, marked so its list can release its address. */
export function connectorFetch(connector: Connector | undefined): typeof fetch {
  const fetchImpl = serverFetch();
  return connector ? (input, init) => fetchImpl(input, { ...init, connector } as RequestInit) : fetchImpl;
}

/** Only tests turn this on, in their own process: their fake services listen on loopback, which safeFetch never
 * reaches. The server never calls it (scripts/testing/desktop-removed-ratchet.test.ts). */
let plainFetch = false;
export function usePlainFetchInTests(on = true): void {
  plainFetch = on;
}

/** The server's fetch for content from outside: safeFetch, always (2026-12-14-26). */
export function serverFetch(): typeof fetch {
  return plainFetch ? globalThis.fetch : (safeFetch as typeof fetch);
}
