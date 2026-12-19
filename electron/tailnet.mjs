// What Tailscale says about this computer, and the exact names and addresses a share on the tailnet answers to. Runs
// nothing and imports only shared/tailnet.mjs, so the window's bundle can read it too.

import { bareAddress, inTailscaleRange, isNodeName, isTailnetName, tailnetSuffix } from "../shared/tailnet.mjs";

export { bareAddress, inTailscaleRange, isNodeName, isTailnetHost, isTailnetName, sameTailnet, tailnetSuffix } from "../shared/tailnet.mjs";

const TAILSCALE_V6 = /^fd7a:115c:a1e0:/i;

/** Default HTTPS ports `tailscale serve` tries in order when alternate-port fallback is enabled. */
export const DEFAULT_HTTPS_SERVE_PORTS = Object.freeze([443, 8443, 10000]);

/** The macOS app's command-line tool chooses CLI mode from its environment; keep it explicit.
 * https://tailscale.com/docs/reference/tailscale-cli?tab=macos */
export function tailscaleEnvironment(env = process.env) {
  const delimiter = typeof process !== "undefined" && process.platform === "win32" ? ";" : ":";
  return {
    ...env,
    PATH: [env?.PATH ?? "", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].filter(Boolean).join(delimiter),
    TAILSCALE_BE_CLI: "1",
  };
}

/** Addresses on Tailscale's own interface: `tailscale0` on Linux, "Tailscale" on Windows, and on macOS the utun that
 * carries a fd7a:115c:a1e0::/48 address. IPv4 first. */
export function tailnetInterfaceAddresses(interfaces) {
  const found = [];
  for (const [name, entries = []] of Object.entries(interfaces ?? {})) {
    const list = entries ?? [];
    if (!/^tailscale/i.test(name) && !list.some((entry) => TAILSCALE_V6.test(entry?.address ?? ""))) continue;
    for (const entry of list) {
      const address = bareAddress(entry?.address);
      if (inTailscaleRange(address) && !found.includes(address)) found.push(address);
    }
  }
  return found.sort((a, b) => Number(a.includes(":")) - Number(b.includes(":")));
}

export const onTailnet = (interfaces) => tailnetInterfaceAddresses(interfaces).length > 0;

function parseTailscaleObject(stdout) {
  let parsed;
  try {
    parsed = JSON.parse(String(stdout ?? ""));
  } catch {
    return null;
  }
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
}

const sortAddresses = (ips) =>
  (Array.isArray(ips) ? ips : []).map(bareAddress).filter(inTailscaleRange).sort((a, b) => Number(a.includes(":")) - Number(b.includes(":")));

/**
 * One `tailscale status --json`, read: `state` is "ready" (signed in and connected), "signed-out", "not-running" or
 * "needs-approval"; `name` this computer's MagicDNS name; `addresses` its tailnet addresses; `https` whether the tailnet
 * hands out certificates (`CertDomains`, or the `https` capability in `Self.CapMap`), without which `tailscale serve`
 * waits on an enablement link. Null when the text is not that JSON.
 */
export function readTailscaleStatusJson(stdout) {
  const parsed = parseTailscaleObject(stdout);
  if (!parsed) return null;
  const self = parsed.Self && typeof parsed.Self === "object" ? parsed.Self : {};
  const dns = typeof self.DNSName === "string" ? self.DNSName.trim().toLowerCase().replace(/\.$/, "") : "";
  const backend = typeof parsed.BackendState === "string" ? parsed.BackendState : "";
  const state = backend === "Running" ? "ready" : backend === "NeedsMachineAuth" ? "needs-approval" : backend === "Stopped" || backend === "Starting" || backend === "NoState" ? "not-running" : "signed-out";
  const addresses = sortAddresses(self.TailscaleIPs);
  const certDomains = Array.isArray(parsed.CertDomains) && parsed.CertDomains.some((domain) => typeof domain === "string" && domain);
  const capability = self.CapMap && typeof self.CapMap === "object" && Object.hasOwn(self.CapMap, "https");
  return { state, name: isNodeName(dns) ? dns : null, addresses, https: Boolean(certDomains || capability) };
}

/**
 * Richer view of `tailscale status --json` for multi-tailnet and peer discovery: includes the active tailnet identity
 * (`CurrentTailnet` / `MagicDNSSuffix`) and all valid tailnet peers (online first). Null when stdout is not status JSON.
 */
export function readTailscaleNetworkJson(stdout) {
  const parsed = parseTailscaleObject(stdout);
  if (!parsed) return null;
  const base = readTailscaleStatusJson(stdout);
  if (!base) return null;
  const current = parsed.CurrentTailnet && typeof parsed.CurrentTailnet === "object" ? parsed.CurrentTailnet : {};
  const rawSuffix = typeof current.MagicDNSSuffix === "string" && current.MagicDNSSuffix.trim()
    ? current.MagicDNSSuffix
    : typeof parsed.MagicDNSSuffix === "string" ? parsed.MagicDNSSuffix : "";
  const magicDnsSuffix = rawSuffix.trim().toLowerCase().replace(/\.$/, "") || (base.name ? tailnetSuffix(base.name) : null);
  const tailnetName = typeof current.Name === "string" && current.Name.trim() ? current.Name.trim() : magicDnsSuffix;
  const peers = [];
  if (parsed.Peer && typeof parsed.Peer === "object" && !Array.isArray(parsed.Peer)) {
    for (const [key, value] of Object.entries(parsed.Peer)) {
      if (!value || typeof value !== "object") continue;
      const dns = typeof value.DNSName === "string" ? value.DNSName.trim().toLowerCase().replace(/\.$/, "") : "";
      const dnsName = isNodeName(dns) ? dns : null;
      const addresses = sortAddresses(value.TailscaleIPs);
      if (!dnsName && addresses.length === 0) continue;
      const hostName = typeof value.HostName === "string" && value.HostName.trim()
        ? value.HostName.trim()
        : dnsName ? dnsName.split(".")[0] : addresses[0];
      peers.push({
        id: typeof value.ID === "string" && value.ID ? value.ID : key,
        hostName,
        dnsName,
        tailnet: dnsName ? tailnetSuffix(dnsName) : magicDnsSuffix,
        addresses,
        os: typeof value.OS === "string" && value.OS.trim() ? value.OS.trim().toLowerCase() : null,
        online: value.Online === true,
        active: value.Active === true,
      });
    }
  }
  peers.sort((a, b) => Number(b.online) - Number(a.online) || Number(b.active) - Number(a.active) || a.hostName.localeCompare(b.hostName));
  return { ...base, tailnet: { name: tailnetName || null, magicDnsSuffix: magicDnsSuffix || null }, peers };
}

/**
 * Parses `tailscale switch --list` output (ID, Tailnet, Account) so callers can detect multiple Tailscale profiles
 * on the same machine and see which tailnet is currently active (marked with `*`).
 */
export function parseTailscaleProfiles(stdout) {
  const lines = String(stdout ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const profiles = [];
  for (const line of lines) {
    if (/^id\s+tailnet\s+account$/i.test(line)) continue;
    const match = /^(\S+)\s+(\S+)\s+(.+)$/.exec(line);
    if (!match) continue;
    const [, id, tailnet, rawAccount] = match;
    const active = rawAccount.endsWith("*");
    const account = active ? rawAccount.slice(0, -1).trim() : rawAccount.trim();
    profiles.push({ id, tailnet, account, active });
  }
  return profiles;
}

/** Whether `tailscale serve status --json` has anything on `port`, foreground sessions included. Unreadable counts as
 * taken: a share the person made themselves is never replaced on a guess. */
export function servePortTaken(stdout, port = 443) {
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return true;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return true;
  const holds = (config) => Boolean(config?.TCP && Object.hasOwn(config.TCP, String(port)));
  return holds(parsed) || Object.values(parsed.Foreground ?? {}).some(holds);
}

/** Picks the first port from `ports` not currently occupied in `tailscale serve status --json`, or null if none are free. */
export function pickAvailableServePort(stdout, ports = DEFAULT_HTTPS_SERVE_PORTS) {
  for (const port of ports) {
    if (Number.isInteger(port) && port > 0 && port <= 65535 && !servePortTaken(stdout, port)) return port;
  }
  return null;
}

const authority = (host, port) => (host.includes(":") ? `[${host}]` : host) + (port ? `:${port}` : "");

/** The address another computer opens: `https://<name>` when `tailscale serve` fronts this one with HTTPS, else
 * `http://<name>:<port>` (inside WireGuard, so encrypted despite the http). */
export function tailnetOrigin(name, port, https = false) {
  if (https) return port && port !== 443 ? `https://${name}:${port}` : `https://${name}`;
  return `http://${authority(name, port)}`;
}

/**
 * Security: the only Host headers a listener on the tailnet answers, exactly: its MagicDNS name and the addresses it is
 * bound to, each with its port. A page that rebinds its own name to a tailnet address sends that name, so it is refused.
 * Pass `allowCustomDomain: true` for Headscale / custom tailnet suffixes.
 */
export function tailnetHosts({ name, addresses = [], port, allowCustomDomain = false }) {
  const hosts = new Set();
  if (isTailnetName(name) || (allowCustomDomain && isNodeName(name))) {
    const bare = name.toLowerCase().replace(/\.$/, "");
    hosts.add(authority(bare, port));
  }
  for (const address of addresses) {
    const value = bareAddress(address);
    if (value) hosts.add(authority(value, port));
  }
  return hosts;
}
