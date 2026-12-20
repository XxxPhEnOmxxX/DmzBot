// Security: what the bots' browser and a bot's box refuse, address class by address class. The removal of the egress
// rules' unused branches (2026-12-14-26, 7-C3) must leave every row refused for the same reason.
import { BlockList } from "node:net";
import { describe, expect, it } from "vitest";

import { BOX_EGRESS_RULES, boxRefusal } from "../../bot-box/egress-gate.ts";
import { refusalFor, type EgressRules } from "./policy.ts";
import { BrowserEgress } from "./registry.ts";

/** A documentation address (TEST-NET-3) standing in for one of this server's own interface addresses. */
const OWN_ADDRESS = "203.0.113.9";
const own = (): BlockList => {
  const list = new BlockList();
  list.addAddress(OWN_ADDRESS, "ipv4");
  return list;
};

/** The rules the bots' browser runs under: the one `configure` in production (server/host/browser.ts). */
function browserRules(): EgressRules {
  const egress = new BrowserEgress();
  egress.configure({ host: "server", config: () => undefined });
  return egress.rules();
}

type Row = [label: string, target: string, addresses: string[], browser: string | null, box: string | null];

// box: the self-check's gate (server/bot-box/self-check.ts), where boxRefusal decides alone. A bot's own box closes
// every non-public address before boxRefusal is asked (egress-gate.ts, fixedBlocks). Both run under the fixed blocks.
const ROWS: Row[] = [
  ["public", "example.com:443", ["93.184.215.14"], null, null],
  ["public IPv6", "example.com:443", ["2606:2800:220:1::1"], null, null],
  ["cloud metadata", "169.254.169.254:80", ["169.254.169.254"], "metadata", "metadata"],
  ["cloud metadata, IPv6", "[fd00:ec2::254]:80", ["fd00:ec2::254"], "metadata", "metadata"],
  ["cloud metadata, Alibaba", "100.100.100.200:80", ["100.100.100.200"], "metadata", "metadata"],
  ["loopback by name", "localhost:3000", ["127.0.0.1"], "this-computer", "this-computer"],
  ["loopback by address", "127.0.0.1:3000", ["127.0.0.1"], "this-computer", "this-computer"],
  ["loopback, IPv6", "[::1]:3000", ["::1"], "this-computer", "this-computer"],
  ["DmzBot's own port", "localhost:8799", ["127.0.0.1"], "this-computer", "this-computer"],
  ["a public name pointing at loopback", "rebind.example:3000", ["127.0.0.1"], "this-computer", "this-computer"],
  ["this server's own address", `${OWN_ADDRESS}:3000`, [OWN_ADDRESS], "this-computer", "this-computer"],
  ["private 10/8", "10.0.0.5:443", ["10.0.0.5"], "local-network", "local-network"],
  ["private 172.16/12", "172.16.0.1:443", ["172.16.0.1"], "local-network", "local-network"],
  ["private 192.168/16", "nas.local:443", ["192.168.1.20"], "local-network", "local-network"],
  ["shared address space 100.64/10", "100.64.0.1:443", ["100.64.0.1"], "local-network", "local-network"],
  ["unique local fc00::/7", "[fd12::5]:443", ["fd12::5"], "local-network", "local-network"],
  ["site-local fec0::/10", "[fec0::1]:443", ["fec0::1"], "local-network", "local-network"],
  ["link-local", "169.254.1.1:80", ["169.254.1.1"], "link-local", "link-local"],
  ["link-local, IPv6", "[fe80::1]:80", ["fe80::1"], "link-local", "link-local"],
  ["unspecified", "0.0.0.0:80", ["0.0.0.0"], "reserved", "reserved"],
  ["multicast", "224.0.0.1:80", ["224.0.0.1"], "reserved", "reserved"],
  ["multicast, IPv6", "[ff02::1]:80", ["ff02::1"], "reserved", "reserved"],
  ["Teredo", "[2001::1]:80", ["2001::1"], "reserved", "reserved"],
  ["local-use NAT64", "[64:ff9b:1::1]:80", ["64:ff9b:1::1"], "reserved", "reserved"],
  ["not an address", "odd.example:80", ["not-an-address"], "reserved", "reserved"],
  ["Fake-IP", "example.com:443", ["198.18.0.7"], "fakeIp", "fakeIp"],
  ["Fake-IP, IPv4-mapped", "github.com:443", ["::ffff:198.18.1.2"], "fakeIp", "fakeIp"],
  ["NAT64 carrying a private address", "[64:ff9b::a00:1]:80", ["64:ff9b::a00:1"], "local-network", "local-network"],
  ["6to4 carrying a private address", "[2002:a00:1::1]:80", ["2002:a00:1::1"], "local-network", "local-network"],
  ["IPv4-mapped loopback", "[::ffff:127.0.0.1]:3000", ["::ffff:127.0.0.1"], "this-computer", "this-computer"],
  ["NAT64 carrying metadata", "[64:ff9b::a9fe:a9fe]:80", ["64:ff9b::a9fe:a9fe"], "metadata", "metadata"],
  ["a public name with one private answer", "mixed.example:443", ["93.184.215.14", "10.0.0.9"], "local-network", "local-network"],
];

const target = (text: string) => {
  const at = text.lastIndexOf(":");
  return { host: text.slice(0, at).replace(/^\[|\]$/g, ""), port: Number(text.slice(at + 1)) };
};

describe("what the bots' browser and a bot's box refuse, by address class", () => {
  it.each(ROWS)("%s", async (_label, destination, addresses, browser, box) => {
    const resolved = addresses.map((address) => ({ address }));
    expect(await refusalFor(target(destination), resolved, browserRules(), own())).toBe(browser);
    expect(await refusalFor(target(destination), resolved, BOX_EGRESS_RULES, own())).toBe(box);
  });

  it("leaves an empty answer to the gate", async () => {
    expect(await refusalFor({ host: "empty.example", port: 443 }, [], browserRules(), own())).toBeNull();
    expect(await refusalFor({ host: "empty.example", port: 443 }, [], BOX_EGRESS_RULES, own())).toBeNull();
  });

  it("decides a box's connections by the box's rules", async () => {
    expect(await boxRefusal({ host: "10.0.0.5", port: 443 }, [{ address: "10.0.0.5", family: 4 }])).toBe("local-network");
  });
});
