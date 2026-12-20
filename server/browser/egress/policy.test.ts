import { BlockList } from "node:net";
import { describe, expect, it } from "vitest";

import { addressClass, allowList, browserEgressConfigSchema, namesThisMachine, parseAllowEntry, refusalFor, type EgressRules } from "./policy.ts";

// A public address this machine holds, and its LAN address.
const own = new BlockList();
own.addAddress("198.51.100.7", "ipv4");
own.addAddress("192.168.1.5", "ipv4");
// The address a fake-IP proxy (Clash, Surge) gives its own TUN interface.
own.addAddress("198.18.0.1", "ipv4");

const decide = (target: string, addresses: string[], rules: EgressRules = {}) => {
  const [name, port] = target.split(/:(?=\d+$)/);
  return refusalFor({ host: name!, port: Number(port) }, addresses.map((address) => ({ address })), rules, own);
};

describe("address classes", () => {
  it.each([
    ["93.184.215.14", "public"],
    ["2606:2800:21f:cb07:6820:80da:af6b:8b2c", "public"],
    ["127.0.0.1", "loopback"],
    ["127.5.6.7", "loopback"],
    ["::1", "loopback"],
    ["::ffff:7f00:1", "loopback"],
    ["::ffff:127.0.0.1", "loopback"],
    ["0.0.0.0", "reserved"],
    ["::", "reserved"],
    ["::7f00:1", "reserved"],
    ["198.18.0.1", "reserved"],
    ["224.0.0.251", "reserved"],
    ["255.255.255.255", "reserved"],
    ["ff02::1", "reserved"],
    ["2001::1", "reserved"],
    ["64:ff9b:1::1", "reserved"],
    ["169.254.169.254", "metadata"],
    ["fd00:ec2::254", "metadata"],
    ["100.100.100.200", "metadata"],
    ["169.254.1.1", "link-local"],
    ["fe80::1", "link-local"],
    ["fe80::1%en0", "link-local"],
    ["10.1.2.3", "private"],
    ["172.16.0.1", "private"],
    ["192.168.0.1", "private"],
    ["100.64.0.7", "private"],
    ["fd12:3456::1", "private"],
    ["fdaa::1", "private"],
    ["fec0::1", "private"],
    ["fec0:0:0:ffff::1", "private"],
    ["::ffff:0:127.0.0.1", "loopback"],
    ["::ffff:0:10.0.0.1", "private"],
    ["::ffff:0:169.254.169.254", "metadata"],
    ["::ffff:0:34.117.59.81", "public"],
    ["::ffff:10.0.0.1", "private"],
    ["198.51.100.7", "this-machine"],
    ["::ffff:c633:6407", "this-machine"],
    ["192.168.1.5", "this-machine"],
    // NAT64 and 6to4 stand for the IPv4 address they carry; a public one stays public.
    ["64:ff9b::7f00:1", "loopback"],
    ["64:ff9b::a00:1", "private"],
    ["64:ff9b::5db8:d70e", "public"],
    ["2002:7f00:1::1", "loopback"],
    ["2002:a9fe:a9fe::1", "metadata"],
    ["not an address", "reserved"],
  ])("%s is %s", (address, expected) => {
    expect(addressClass(address, own)).toBe(expected);
  });
});

describe("what a bot's browser reaches", () => {
  it("reaches the public internet", async () => {
    expect(await decide("example.com:443", ["93.184.215.14", "2606:2800:21f:cb07:6820:80da:af6b:8b2c"])).toBeNull();
  });

  it("never reaches DmzBot's own ports, on loopback or on this machine's own addresses", async () => {
    for (const [target, address] of [["127.0.0.1:8799", "127.0.0.1"], ["localhost:8799", "::1"], ["::ffff:7f00:1:8799", "::ffff:7f00:1"], ["192.168.1.5:8799", "192.168.1.5"], ["198.51.100.7:8799", "198.51.100.7"]]) {
      expect(await decide(target!, [address!]), target).toBe("this-computer");
    }
  });

  it("never reaches cloud metadata, link-local or reserved addresses", async () => {
    expect(await decide("169.254.169.254:80", ["169.254.169.254"])).toBe("metadata");
    expect(await decide("metadata.google.internal:80", ["169.254.169.254"])).toBe("metadata");
    expect(await decide("fd00:ec2::254:80", ["fd00:ec2::254"])).toBe("metadata");
    expect(await decide("100.100.100.200:80", ["100.100.100.200"])).toBe("metadata");
    expect(await decide("printer:631", ["169.254.7.7"])).toBe("link-local");
    expect(await decide("0.0.0.0:8080", ["0.0.0.0"])).toBe("reserved");
    expect(await decide("224.0.0.1:80", ["224.0.0.1"])).toBe("reserved");
  });

  it("reports the specific refusal for the benchmarking range", async () => {
    expect(await decide("example.com:443", ["198.18.0.7"])).toBe("fakeIp");
    expect(await decide("mixed.example:443", ["203.0.113.7", "::ffff:198.19.255.254"])).toBe("fakeIp");
    expect(await decide("198.18.0.7:443", ["198.18.0.7"])).toBe("fakeIp");
    expect(await decide("example.com:443", ["64:ff9b::c612:7"])).toBe("fakeIp");
    expect(await decide("example.com:443", ["2002:c612:7::1"])).toBe("fakeIp");
  });

  it("keeps a bot's browser off this server's loopback, its own sites and the local network", async () => {
    expect(await decide("localhost:3000", ["127.0.0.1"])).toBe("this-computer");
    expect(await decide("app.example:443", ["198.51.100.7"])).toBe("this-computer");
    expect(await decide("evil.example:5173", ["127.0.0.1"])).toBe("this-computer");
    expect(await decide("nas:443", ["10.0.0.20"])).toBe("local-network");
  });

  it("refuses when any address a name resolves to is refused", async () => {
    expect(await decide("mixed.example:443", ["93.184.215.14", "10.0.0.1"])).toBe("local-network");
  });

  it("opens a fixed block only for the exact site an administrator released", async () => {
    const released: EgressRules = { released: (target, addresses) => target.host === "nas" && target.port === 443 && addresses.every((address) => address === "10.0.0.20") };
    expect(await decide("nas:443", ["10.0.0.20"], released)).toBeNull();
    expect(await decide("nas:444", ["10.0.0.20"], released)).toBe("local-network");
    expect(await decide("nas:443", ["10.0.0.21"], released)).toBe("local-network");
  });
});

describe("browserEngine.egress.allow", () => {
  it("parses addresses and ranges with an optional port", () => {
    expect(parseAllowEntry("10.0.0.5")).toEqual({ network: "10.0.0.5", prefix: 32, port: null });
    expect(parseAllowEntry("192.168.1.0/24")).toEqual({ network: "192.168.1.0", prefix: 24, port: null });
    expect(parseAllowEntry("10.0.0.5:8080")).toEqual({ network: "10.0.0.5", prefix: 32, port: 8080 });
    expect(parseAllowEntry("10.0.0.0/8:443")).toEqual({ network: "10.0.0.0", prefix: 8, port: 443 });
    expect(parseAllowEntry("fd12::1")).toEqual({ network: "fd12::1", prefix: 128, port: null });
    expect(parseAllowEntry("fd12::/48")).toEqual({ network: "fd12::", prefix: 48, port: null });
    expect(parseAllowEntry("[fd12::1]:443")).toEqual({ network: "fd12::1", prefix: 128, port: 443 });
    expect(parseAllowEntry("[fd12::]/48:443")).toEqual({ network: "fd12::", prefix: 48, port: 443 });
    for (const bad of ["nas.local", "10.0.0.5:0", "10.0.0.5:70000", "10.0.0.0/33", "fd12::/129", "", "10.0.0.5:", "[fd12::1]"+"x"]) {
      expect(parseAllowEntry(bad), bad).toBeNull();
    }
  });

  it("matches only the listed addresses and ports", () => {
    const allowed = allowList(["192.168.1.0/24", "10.0.0.5:8080", "[fd12::1]:443"]);
    expect(allowed("192.168.1.77", 80)).toBe(true);
    expect(allowed("::ffff:192.168.1.77", 80)).toBe(true);
    expect(allowed("192.168.2.1", 80)).toBe(false);
    expect(allowed("10.0.0.5", 8080)).toBe(true);
    expect(allowed("10.0.0.5", 8081)).toBe(false);
    expect(allowed("fd12::1", 443)).toBe(true);
    expect(allowed("fd12::1", 80)).toBe(false);
    expect(allowList(undefined)("10.0.0.5", 80)).toBe(false);
  });

  it("lets an entry for one loopback address cover the other on the same port only", () => {
    const v4 = allowList(["127.0.0.1:4321"]);
    expect(v4("127.0.0.1", 4321)).toBe(true);
    expect(v4("::1", 4321)).toBe(true);
    expect(v4("::1", 4322)).toBe(false);
    expect(v4("127.0.0.2", 4321)).toBe(false);
    expect(allowList(["[::1]:4321"])("127.0.0.1", 4321)).toBe(true);
    expect(allowList(["[::1]:4321"])("127.0.0.1", 4322)).toBe(false);
    expect(allowList(["127.0.0.0/8"])("::1", 80)).toBe(false);
    expect(allowList(["10.0.0.5:4321"])("::1", 4321)).toBe(false);
    expect(allowList(["127.0.0.1"])("::1", 4321)).toBe(false);
    expect(allowList(["::1"])("127.0.0.1", 4321)).toBe(false);
  });

  it("refuses a config entry it cannot read", () => {
    expect(browserEgressConfigSchema.safeParse({ allow: ["10.0.0.0/8"], localNetwork: false }).success).toBe(true);
    expect(browserEgressConfigSchema.safeParse({ allow: ["nas.local"] }).success).toBe(false);
  });
});

describe("names that mean this machine", () => {
  it("are address literals and localhost names", () => {
    for (const host of ["127.0.0.1", "::1", "10.0.0.5", "localhost", "LOCALHOST", "localhost.", "app.localhost", "a.b.localhost."]) expect(namesThisMachine(host), host).toBe(true);
    for (const host of ["example.com", "localhost.example.com", "mylocalhost", "localtest.me"]) expect(namesThisMachine(host), host).toBe(false);
  });
});

describe("the fixed blocks", () => {
  it.each([
    ["loopback by address", "127.0.0.1:3000", ["127.0.0.1"]],
    ["localhost", "localhost:3000", ["127.0.0.1", "::1"]],
    ["IPv6 loopback", "[::1]:3000", ["::1"]],
    ["IPv4-mapped loopback", "x.test:80", ["::ffff:127.0.0.1"]],
    ["the local network", "nas.test:443", ["192.168.1.20"]],
    ["IPv6 unique local", "x.test:443", ["fd12::1"]],
    ["this machine's own public address", "me.test:443", ["198.51.100.7"]],
    ["link-local", "x.test:80", ["169.254.1.1"]],
    ["the metadata service", "x.test:80", ["169.254.169.254"]],
    ["a reserved address", "x.test:80", ["0.0.0.0"]],
    ["NAT64 of a private address", "x.test:80", ["64:ff9b::a00:1"]],
    ["a name with one public and one private address", "mixed.test:443", ["93.184.215.14", "10.0.0.9"]],
  ])("refuses %s", async (_label, target, addresses) => {
    expect(await decide(target, addresses)).not.toBeNull();
  });

  it("still lets a public address through", async () => {
    expect(await decide("example.com:443", ["93.184.215.14"])).toBeNull();
  });
});
