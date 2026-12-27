// docs/self-hosting.md, the proxy's steps, says which address the failed sign-ins are counted by, as
// clientAddress (server/identity/throttle.ts) takes it (2026-12-27-69).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const text = readFileSync(new URL("../../docs/self-hosting.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const section = text.split("\n## Putting a proxy in front\n")[1]!.split("\n## ")[0]!.replace(/\s+/g, " ");

describe("docs/self-hosting.md, Putting a proxy in front", () => {
  it("says the last forwarded address counts, only on the proxy's socket", () => {
    expect(section).not.toMatch(/first forwarded/i);
    expect(section).toContain("DMZ_TUNNEL_SOCKET");
    expect(section).toMatch(/\*\*last\*\* address/);
  });

  it("warns that behind a TCP proxy on loopback everyone is one address", () => {
    expect(section).toMatch(/over TCP on loopback/);
    expect(section).toMatch(/30 failed sign-ins in 15 minutes, from anyone/);
  });
});
