import { BlockList } from "node:net";
import { describe, expect, it } from "vitest";

import { isFixedBlock } from "./safe-fetch.ts";

const NONE = new BlockList();

describe("isFixedBlock", () => {
  it.each([
    ["IPv4 loopback", "127.0.0.1"], ["IPv4 loopback range", "127.5.5.5"], ["IPv6 loopback", "::1"],
    ["10/8", "10.1.2.3"], ["172.16/12", "172.16.0.1"], ["192.168/16", "192.168.1.1"], ["carrier-grade NAT", "100.64.0.1"],
    ["IPv6 unique local", "fc00::1"], ["Fly's private network", "fdaa::1"],
    ["IPv4 link-local", "169.254.1.1"], ["IPv6 link-local", "fe80::1"], ["IPv6 link-local with a zone", "fe80::1%eth0"],
    ["AWS, Azure, GCP and Oracle metadata", "169.254.169.254"], ["AWS IPv6 metadata", "fd00:ec2::254"], ["Alibaba metadata", "100.100.100.200"],
    ["this network", "0.0.0.0"], ["unspecified IPv6", "::"], ["benchmarking and Fake-IP", "198.18.0.1"], ["multicast", "224.0.0.1"], ["IPv6 multicast", "ff02::1"],
    ["IPv4-mapped loopback", "::ffff:127.0.0.1"], ["IPv4-mapped private", "::ffff:10.0.0.1"], ["IPv4-mapped metadata", "::ffff:169.254.169.254"],
    ["NAT64 of a private address", "64:ff9b::a00:1"], ["6to4 of a private address", "2002:a00:1::"],
    ["not an address", "example.com"],
  ])("blocks %s (%s)", (_label, address) => {
    expect(isFixedBlock(address, NONE)).toBe(true);
  });

  it.each([["IPv4", "1.1.1.1"], ["IPv6", "2606:4700:4700::1111"], ["IPv4-mapped public", "::ffff:1.1.1.1"], ["NAT64 of a public address", "64:ff9b::101:101"]])(
    "lets a public %s address through (%s)",
    (_label, address) => {
      expect(isFixedBlock(address, NONE)).toBe(false);
    },
  );

  it("blocks this machine's own public address, which reaches the server's own services", () => {
    const own = new BlockList();
    own.addAddress("1.1.1.1", "ipv4");
    expect(isFixedBlock("1.1.1.1", own)).toBe(true);
    expect(isFixedBlock("1.0.0.1", own)).toBe(false);
  });

  it("reads this machine's own addresses when none are passed", () => {
    expect(isFixedBlock("127.0.0.1")).toBe(true);
    expect(isFixedBlock("1.1.1.1")).toBe(false);
  });
});
