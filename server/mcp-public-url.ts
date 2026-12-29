// Whether an MCP server's address is out on the public internet. Below Full access a bot may turn on such a server
// itself, since it only connects to an address anyone could reach; one on the person's own computer or network (loopback,
// a LAN address, a local name, this machine's own address) stays behind the person's yes, by the fixed blocks' one list.
// Anything unclear counts as not public, so it keeps the card.
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP, type BlockList } from "node:net";

import { ownAddresses } from "../shared/egress-addresses.mjs";
import { isFixedBlock } from "./safe-fetch.ts";

/** Every address a host name resolves to. */
export type HostLookup = (host: string) => Promise<ReadonlyArray<{ address: string }>>;

/** A name only this machine or its network knows. */
export const LOCAL_NAME = /(?:^|\.)(?:localhost|local|internal|lan|home\.arpa|ts\.net)$/;
const lookupAll: HostLookup = (host) => dnsLookup(host, { all: true, verbatim: true });

/** `own`: this machine's addresses, read when the URL is judged unless a test passes its own. */
export async function publicMcpUrl(raw: string, lookup: HostLookup = lookupAll, own: BlockList = ownAddresses()): Promise<boolean> {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!host || LOCAL_NAME.test(host)) return false;
  if (isIP(host)) return !isFixedBlock(host, own);
  try {
    const addresses = await lookup(host);
    return addresses.length > 0 && addresses.every((entry) => !isFixedBlock(entry.address, own));
  } catch {
    return false;
  }
}
