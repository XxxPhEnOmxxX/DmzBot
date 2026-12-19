import { describe, expect, it } from "vitest";

import { bareAddress, inTailscaleRange, isNodeName, isTailnetHost, isTailnetName, sameTailnet, tailnetSuffix } from "./tailnet.mjs";

describe("Tailscale's ranges and names", () => {
  it("knows Tailscale's ranges, MagicDNS names, and tailnet suffix comparisons", () => {
    expect(inTailscaleRange("100.64.0.1")).toBe(true);
    expect(inTailscaleRange("::ffff:100.127.255.254")).toBe(true);
    expect(inTailscaleRange("100.128.0.1")).toBe(false);
    expect(inTailscaleRange("[fd7a:115c:a1e0::1]")).toBe(true);
    expect(inTailscaleRange("fd00::1")).toBe(false);
    expect(isTailnetName("MacMini.tail1234.ts.net.")).toBe(true);
    expect(isNodeName("mini.example.internal.")).toBe(true);
    for (const host of ["ts.net", "evil.ts.net.example.com", "a..ts.net", "-x.ts.net", "macmini.local"]) expect(isTailnetName(host)).toBe(false);
    expect(isTailnetHost("100.101.102.103")).toBe(true);
    expect(isTailnetHost("192.168.1.20")).toBe(false);
    expect(bareAddress("::ffff:100.101.102.103")).toBe("100.101.102.103");
    expect(tailnetSuffix("MacMini.tail1234.ts.net.")).toBe("tail1234.ts.net");
    expect(sameTailnet("box.tail1234.ts.net", "tail1234.ts.net")).toBe(true);
    expect(sameTailnet("box.tail1234.ts.net", "other.tail5678.ts.net")).toBe(false);
  });
});
