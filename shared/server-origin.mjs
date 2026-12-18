// Which origins a client may talk to, and the address the server suggests. The server, the CLI and the desktop app
// (electron/server-address.mjs) read it.

/** The port `dmzbot serve` and the desktop app listen on. */
export const DEFAULT_PORT = 8799;
export const EXAMPLE_ADDRESS = `http://192.168.1.20:${DEFAULT_PORT}`;

const bareHost = (host) => String(host ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");

function ipv4(host) {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!parts) return null;
  const octets = parts.slice(1).map(Number);
  return octets.some((octet) => octet > 255) ? null : octets;
}

export function isLoopbackHost(host) {
  const name = bareHost(host);
  const v4 = ipv4(name);
  return name === "localhost" || name.endsWith(".localhost") || name === "::1" || (v4 !== null && v4[0] === 127);
}

/**
 * A host only this machine or a network the person runs can reach: loopback, RFC 1918, CGNAT 100.64/10 (Tailscale),
 * link-local, IPv6 unique-local, `*.ts.net`, `*.local`, `*.home.arpa` and single-label names. Plain http stays on
 * such a network; any other host is the open internet, where http would carry the session in clear.
 */
export function isPrivateHost(host) {
  const name = bareHost(host);
  if (!name) return false;
  const v4 = ipv4(name);
  if (v4) {
    const [a, b] = v4;
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  if (/^\d+(\.\d+){0,3}$/.test(name)) return false;
  if (name.includes(":")) return name === "::1" || /^f[cd][0-9a-f]{0,2}:/.test(name) || /^fe[89ab][0-9a-f]?:/.test(name);
  if (isLoopbackHost(name) || [".ts.net", ".local", ".home.arpa"].some((suffix) => name.endsWith(suffix))) return true;
  return !name.includes(".") && /^[a-z0-9-]+$/.test(name);
}

/** An origin a client may talk to: https anywhere, http only on a private network. Everything else is refused. */
export function allowedServerOrigin(origin) {
  try {
    const url = new URL(origin);
    if (url.username || url.password) return false;
    return url.protocol === "https:" || (url.protocol === "http:" && isPrivateHost(url.hostname));
  } catch {
    return false;
  }
}
