// The names and addresses that belong to a tailnet. Runs nothing and imports nothing, so the window's bundle can read
// it too.

const TAILSCALE_V6 = /^fd7a:115c:a1e0:/i;
const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const TAILNET_NAME = new RegExp(`^(?=.{1,253}$)${LABEL}(?:\\.${LABEL})*\\.ts\\.net$`);
const NODE_NAME = new RegExp(`^(?=.{1,253}$)${LABEL}(?:\\.${LABEL})+$`);

/** An address as a socket reports it, without the IPv4-mapped prefix, zone or brackets. */
export const bareAddress = (address) => String(address ?? "").trim().replace(/^\[|\]$/g, "").replace(/^::ffff:(?=\d)/i, "").replace(/%.*$/, "").toLowerCase();

function ipv4(address) {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!parts) return null;
  const octets = parts.slice(1).map(Number);
  return octets.some((octet) => octet > 255) ? null : octets;
}

/** Tailscale's own ranges: 100.64.0.0/10 and fd7a:115c:a1e0::/48. 100.64/10 is RFC 6598 shared space that carrier NAT
 * and other VPNs use too, so on its own it never proves a tailnet. */
export function inTailscaleRange(address) {
  const value = bareAddress(address);
  const v4 = ipv4(value);
  if (v4) return v4[0] === 100 && v4[1] >= 64 && v4[1] <= 127;
  return TAILSCALE_V6.test(value);
}

/** A MagicDNS name, like `macmini.tail1234.ts.net`; a trailing dot is allowed. */
export function isTailnetName(host) {
  return TAILNET_NAME.test(String(host ?? "").trim().toLowerCase().replace(/\.$/, ""));
}

/** The name Tailscale itself gives this computer: a MagicDNS name, or on a tailnet run by a control server such as
 * Headscale, a name under that tailnet's own suffix (`mini.example.internal`). Two labels at least, never an address. */
export function isNodeName(host) {
  const name = String(host ?? "").trim().toLowerCase().replace(/\.$/, "");
  return NODE_NAME.test(name) && !/^[0-9.]+$/.test(name);
}

/** A host only a tailnet reaches: a MagicDNS name or an address in Tailscale's ranges. */
export const isTailnetHost = (host) => isTailnetName(host) || inTailscaleRange(host);

/** Extracts the tailnet DNS suffix (e.g. `tail1234.ts.net` from `macmini.tail1234.ts.net`), or null. */
export function tailnetSuffix(host) {
  const clean = String(host ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!isNodeName(clean)) return null;
  const parts = clean.split(".");
  if (clean.endsWith(".ts.net")) return parts.length >= 4 ? parts.slice(1).join(".") : null;
  return parts.length >= 3 ? parts.slice(1).join(".") : null;
}

/** Whether two tailnet hostnames (or suffixes) belong to the same tailnet. */
export function sameTailnet(hostOrSuffixA, hostOrSuffixB) {
  const normalize = (value) => {
    const clean = String(value ?? "").trim().toLowerCase().replace(/\.$/, "");
    if (!clean) return null;
    if (isTailnetName(clean)) {
      const parts = clean.split(".");
      return parts.length >= 4 ? parts.slice(1).join(".") : clean;
    }
    return clean;
  };
  const a = normalize(hostOrSuffixA);
  const b = normalize(hostOrSuffixB);
  return Boolean(a && b && a === b);
}
