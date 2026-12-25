// A routine script's fetch, made from the server's process. Security invariant: it reaches public addresses only, and
// this server at the exact origin people use for it (DMZ_PUBLIC_URL), as any visitor: it adds no credential. Every
// name is resolved here, each address checked, and the connection pinned to the checked address, so neither a name
// that resolves to this computer, its network or a cloud's metadata service, nor a redirect to one, nor a DNS rebind
// between check and connect, reaches them. A channel's polling also reaches the exact addresses released for it. tools.shell is no way around it: the bot's box is under the same fixed
// blocks (../bot-box/egress-gate.ts).
import type { LookupAddress } from "node:dns";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";

import { isPublicDomainAddress } from "../custom-domain.ts";
import { type AddressUse, openable, released } from "../internal-addresses.ts";
import type { ScriptTools } from "../routine-script.ts";
import { CROSS_ORIGIN_HEADERS, isFixedBlock } from "../safe-fetch.ts";

const MAX_REDIRECTS = 5;
export const FETCH_BYTES = 1024 * 1024;

type FetchInput = Parameters<ScriptTools["fetch"]>[0];
type FetchAnswer = Awaited<ReturnType<ScriptTools["fetch"]>>;

export interface PublicFetchOptions {
  /** DMZ_PUBLIC_URL: the one origin that may be on this computer or its network. */
  publicUrl?: string;
  /** The list of released internal addresses this fetch may also reach: a channel's polling has one, a routine none. */
  released?: AddressUse;
  /** For tests: how a name resolves. */
  lookup?: (hostname: string) => Promise<LookupAddress[]>;
  /** For tests: which addresses count as public. */
  allowed?: (address: string) => boolean;
  maxBytes?: number;
}

const refusal = (host: string) => `fetch reaches public addresses only, and ${host} is on this computer, its network or a cloud's own service. Neither fetch nor tools.shell reaches it.`;

// Security invariant: both rules must pass. isFixedBlock knows this computer's own addresses, public ones included;
// isPublicDomainAddress closes reserved and documentation ranges that isFixedBlock lets through.
const isPublic = (address: string): boolean => isPublicDomainAddress(address) && !isFixedBlock(address);

/** The one address the request connects to: the name's first address, once every address it has is public. */
async function checkedAddress(url: URL, options: PublicFetchOptions): Promise<LookupAddress> {
  const host = url.hostname.replace(/^\[|\]$/gu, "");
  const publicly = options.allowed ?? isPublic;
  // Security: the whole origin (scheme, name and port), judged again at every redirect.
  const own = URL.parse(options.publicUrl?.trim() ?? "")?.origin === url.origin;
  const allowed = own ? (address: string) => publicly(address) || openable(address) : publicly;
  const family = isIP(host);
  const addresses = family ? [{ address: host, family }] : await (options.lookup ?? ((name) => dnsLookup(name, { all: true, verbatim: true })))(host);
  if (!addresses.length) throw new Error(`fetch could not find ${host}.`);
  const scheme = url.protocol === "https:" ? "https" : "http";
  if (addresses.some((one) => !allowed(one.address))
    && !(options.released && released(options.released, { scheme, host: url.hostname, port: Number(url.port) || (scheme === "https" ? 443 : 80) }, addresses.map((one) => one.address)))) throw new Error(refusal(host));
  return addresses[0]!;
}

function send(url: URL, address: LookupAddress, input: Pick<FetchInput, "method" | "headers" | "body" | "signal">): Promise<IncomingMessage> {
  const pinned: LookupFunction = (_hostname, lookupOptions, callback) => {
    if (lookupOptions.all) callback(null, [address]);
    else callback(null, address.address, address.family);
  };
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const outgoing = request(url, { method: input.method, headers: input.headers, lookup: pinned, agent: false, signal: input.signal }, resolve);
    outgoing.on("error", reject);
    outgoing.end(input.body);
  });
}

async function bodyOf(response: IncomingMessage, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) {
      response.destroy();
      throw new Error(`The response is over ${Math.round(maxBytes / 1024 / 1024)} MB.`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const headersOf = (response: IncomingMessage): Record<string, string> =>
  Object.fromEntries(Object.entries(response.headers).flatMap(([name, value]) => (value === undefined ? [] : [[name, Array.isArray(value) ? value.join(", ") : value]])));

const headersWhere = (headers: Record<string, string>, keep: (name: string) => boolean): Record<string, string> =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => keep(name.toLowerCase())));

/** A fetch that reaches public http and https addresses only, following up to five redirects, each one checked. */
export async function publicFetch(input: FetchInput, options: PublicFetchOptions = {}): Promise<FetchAnswer> {
  let url = new URL(input.url);
  let method = input.method;
  let body = input.body;
  let headers = input.headers;
  for (let hop = 0; ; hop++) {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("fetch reaches http and https addresses only.");
    const response = await send(url, await checkedAddress(url, options), { method, headers, body, signal: input.signal });
    const status = response.statusCode ?? 0;
    const location = response.headers.location;
    if (status >= 300 && status < 400 && location) {
      response.resume();
      if (hop >= MAX_REDIRECTS) throw new Error(`fetch followed ${MAX_REDIRECTS} redirects and stopped.`);
      const next = new URL(location, url);
      // Security invariant: a redirect to another site takes only the headers safeFetch lets go along.
      if (next.origin !== url.origin) headers = headersWhere(headers, (name) => CROSS_ORIGIN_HEADERS.has(name));
      if (status === 303 || ((status === 301 || status === 302) && method === "POST")) {
        method = "GET";
        body = undefined;
        headers = headersWhere(headers, (name) => name !== "content-type" && name !== "content-length");
      }
      url = next;
      continue;
    }
    return { status, headers: headersOf(response), body: await bodyOf(response, options.maxBytes ?? FETCH_BYTES) };
  }
}
