// The exact internal addresses an administrator released in server mode (ADR 0012, 5.5 to 5.7): `apps` for the Postiz
// the Apps card manages, `browser` for the bots' browsers, `data` for the data a bot loads, `mcp` for the company's MCP
// servers, `poll` for a channel's polling, `provider` for a declared AI provider. Every list starts empty.
// Nothing else opens a fixed block.
// Kept light (no server imports): safe-fetch.ts, which the remote MCP proxy bundles, reads it.
import { BlockList, isIP } from "node:net";
import { z } from "zod";

import { addressClass, ownAddresses } from "../shared/egress-addresses.mjs";
import { ADDRESS_SCHEMES, ADDRESS_USES, SCHEME_PORTS, USE_RULES, type AddressScheme, type AddressUse } from "../shared/internal-addresses.ts";

export { ADDRESS_USES, type AddressUse };

export const internalAddressSchema = z.object({
  use: z.enum(ADDRESS_USES),
  scheme: z.enum(ADDRESS_SCHEMES),
  host: z.string().min(1).max(253),
  port: z.number().int().min(1).max(65_535),
  /** What the host resolved to when saved; a connection may reach no other address. */
  addresses: z.array(z.string().max(64)).min(1).max(32),
}).strict();
export type InternalAddress = z.output<typeof internalAddressSchema>;

/** Where a connection goes. `scheme` is left out where it isn't seen (the browser's SOCKS gate). */
export interface AddressTarget { scheme?: AddressScheme; host: string; port: number }

/** Docker's TCP API and Caddy's admin API: never released, whatever their address. */
export const NEVER_PORTS: ReadonlySet<number> = new Set([2375, 2376, 2019]);
/** Common databases: released only on a list whose rule says so (USE_RULES). */
const DATABASE_PORTS: ReadonlySet<number> = new Set([5432, 3306, 6379, 27017, 9200]);

/** Fly's private network links this server to other customers' machines (addressClass calls it private). */
const FLY_PRIVATE = new BlockList();
FLY_PRIVATE.addSubnet("fdaa::", 16, "ipv6");

/** The classes a release opens; every other non-public class stays shut. */
const OPENABLE = new Set(["private", "loopback", "this-machine"]);

export type Forbidden = "never" | "port" | "dmz";

/** Security: a non-public address that may be opened at all: this machine or its network, never metadata, link-local,
 * reserved or Fly's private network. */
export function openable(address: string, own: BlockList = ownAddresses()): boolean {
  const bare = address.split("%", 1)[0]!;
  return OPENABLE.has(addressClass(bare, own)) && !(isIP(bare) === 6 && FLY_PRIVATE.check(bare, "ipv6"));
}

/** Why `address:port` is never released on the `use` list, or null. A public address needs no release and is not forbidden. */
export function forbidden(use: AddressUse, address: string, port: number, ownPort: (port: number) => boolean, own: BlockList = ownAddresses()): Forbidden | null {
  const bare = address.split("%", 1)[0]!;
  if ((addressClass(bare, own) !== "public" || isIP(bare) === 6 && FLY_PRIVATE.check(bare, "ipv6")) && !openable(bare, own)) return "never";
  if (NEVER_PORTS.has(port) || DATABASE_PORTS.has(port) && !USE_RULES[use].databasePorts) return "port";
  if (ownPort(port)) return "dmz";
  return null;
}

/** Where a URL connects. */
export function targetOf(url: URL): AddressTarget {
  const scheme = url.protocol === "https:" ? "https" : "http";
  return { scheme, host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port) || SCHEME_PORTS[scheme] };
}

/** A host as a URL reads it: lowercase, IDN as punycode, IPv6 compressed and unbracketed, no trailing dot. */
function normalHost(host: string): string | null {
  const bare = host.replace(/^\[|\]$/g, "");
  try {
    return new URL(`http://${isIP(bare) === 6 ? `[${bare}]` : bare}/`).hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  } catch {
    return null;
  }
}

/** `scheme://host[:port]` as an administrator writes it: one address, no range, wildcard, path or credential. */
export function parseInternalAddress(text: string): { scheme: AddressScheme; host: string; port: number } | null {
  const match = /^(https?|postgres(?:ql)?|mysql):\/\/([^\s/?#@\\*%]+)\/?$/i.exec(text.trim());
  if (!match) return null;
  const written = match[1]!.toLowerCase();
  const scheme = (written === "postgresql" ? "postgres" : written) as AddressScheme;
  // Read as an http authority, so a database host is normalised like any other.
  let url: URL;
  try { url = new URL(`http://${match[2]}`); } catch { return null; }
  const host = normalHost(url.hostname);
  const given = /:(\d+)$/.exec(match[2]!);
  const port = given ? Number(given[1]) : SCHEME_PORTS[scheme];
  return host && port > 0 ? { scheme, host, port } : null;
}

export function addressText(entry: { scheme: string; host: string; port: number }): string {
  return `${entry.scheme}://${isIP(entry.host) === 6 ? `[${entry.host}]` : entry.host}:${entry.port}`;
}

export interface CheckDeps {
  resolve(host: string): Promise<ReadonlyArray<{ address: string }>>;
  ownPort(port: number): boolean;
  own?: BlockList;
}

export type AddressProblem = "invalid" | "unresolved" | Forbidden;

/** An entry as it is saved: resolved now, every address allowed to be released. */
export async function checkInternalAddress(use: AddressUse, text: string, deps: CheckDeps): Promise<{ ok: true; entry: InternalAddress } | { ok: false; reason: AddressProblem }> {
  const parsed = parseInternalAddress(text);
  if (!parsed || !USE_RULES[use].schemes.includes(parsed.scheme)) return { ok: false, reason: "invalid" };
  const found = isIP(parsed.host) ? [{ address: parsed.host }] : await deps.resolve(parsed.host).catch(() => []);
  if (!found.length || found.length > 32) return { ok: false, reason: "unresolved" };
  for (const { address } of found) {
    const why = forbidden(use, address, parsed.port, deps.ownPort, deps.own);
    if (why) return { ok: false, reason: why };
  }
  return { ok: true, entry: { use, ...parsed, addresses: found.map(({ address }) => address) } };
}

const family = (address: string) => (isIP(address) === 6 ? "ipv6" : "ipv4");

/** Security: whether one of `use`'s entries releases a connection to `target`, which resolved to `addresses`: the exact
 * entry, every address among the ones saved, and none of them forbidden. */
export function releases(
  entries: readonly InternalAddress[],
  use: AddressUse,
  target: AddressTarget,
  addresses: readonly string[],
  ownPort: (port: number) => boolean,
  own: BlockList = ownAddresses(),
): boolean {
  const host = normalHost(target.host);
  if (!host || !addresses.length) return false;
  return entries.some((entry) => {
    if (entry.use !== use || !USE_RULES[use].schemes.includes(entry.scheme)) return false;
    if (entry.port !== target.port || entry.host !== host || (target.scheme && entry.scheme !== target.scheme)) return false;
    const saved = new BlockList();
    for (const address of entry.addresses) if (isIP(address)) saved.addAddress(address, family(address));
    return addresses.every((raw) => {
      const address = raw.split("%", 1)[0]!;
      return isIP(address) !== 0 && saved.check(address, family(address)) && !forbidden(use, address, target.port, ownPort, own);
    });
  });
}

export interface ReleaseSource {
  /** config.json `internalAddresses`, read at each connection. */
  entries(): readonly InternalAddress[];
  /** A port one of DmzBot's own listeners holds. */
  ownPort(port: number): boolean;
}

let source: ReleaseSource | null = null;

/** The server's lists (server/host/internal-addresses.ts); null releases nothing. */
export function setReleaseSource(next: ReleaseSource | null): void {
  source = next;
}

/** The saved entry of the server's `use` list at exactly this scheme, host and port, or null. Which addresses it
 * opens is still `releases`'s to say, at each connection. */
export function savedEntry(use: AddressUse, target: AddressTarget): InternalAddress | null {
  const host = normalHost(target.host);
  return source?.entries().find((entry) => entry.use === use && entry.host === host && entry.port === target.port && entry.scheme === target.scheme) ?? null;
}

/** Whether the server's `use` list releases this connection now. */
export function released(use: AddressUse, target: AddressTarget, addresses: readonly string[]): boolean {
  return source !== null && releases(source.entries(), use, target, addresses, (port) => source!.ownPort(port));
}
