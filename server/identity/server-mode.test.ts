import { describe, expect, it } from "vitest";

import { serverModePairingRefusal } from "../cli-pairing.ts";
import { remoteAccessPaths } from "../cloud-team-policy.ts";
import { readServerMode, serverModePairingRoute, serverModeRefusal } from "./server-mode.ts";

const good = { DMZ_MODE: "server", DMZ_PUBLIC_URL: "https://dmz.example.test" };

describe("server mode", () => {
  it("is on only for DMZ_MODE=server", () => {
    expect(readServerMode({})).toBe(false);
    expect(readServerMode({ DMZ_MODE: "" })).toBe(false);
    expect(readServerMode(good)).toBe(true);
    expect(readServerMode({ DMZ_MODE: " server\n" })).toBe(true);
    expect(readServerMode({ DMZ_MODE: "xyz" })).toBe(false);
  });

  it.each(["xyz", "Server", "local", "1"])("refuses DMZ_MODE=%s and names the value it accepts", (value) => {
    const refusal = serverModeRefusal({ ...good, DMZ_MODE: value });
    expect(refusal).toContain("DMZ_MODE");
    expect(refusal).toContain('"server"');
  });

  it("starts with a public https address and service or no loopback trust", () => {
    expect(serverModeRefusal(good)).toBeNull();
    expect(serverModeRefusal({ ...good, DMZ_LOOPBACK_TRUST: "service" })).toBeNull();
  });

  it.each([
    ["a desktop child", { DMZ_DESKTOP_PARENT: "1" }, "DMZ_DESKTOP_PARENT"],
    ["owner loopback trust", { DMZ_LOOPBACK_TRUST: " Owner " }, "DMZ_LOOPBACK_TRUST"],
    ["no public address", { DMZ_PUBLIC_URL: undefined }, "DMZ_PUBLIC_URL"],
    ["a plain http address", { DMZ_PUBLIC_URL: "http://dmz.example.test" }, "DMZ_PUBLIC_URL"],
    ["an unreadable address", { DMZ_PUBLIC_URL: "dmz.example.test" }, "DMZ_PUBLIC_URL"],
  ])("refuses %s and says what to change", (_label, env, variable) => {
    expect(serverModeRefusal({ ...good, ...env })).toContain(variable);
  });

  it("asks nothing of a local server", () => {
    expect(serverModeRefusal({ DMZ_DESKTOP_PARENT: "1", DMZ_LOOPBACK_TRUST: "owner", DMZ_PUBLIC_URL: "http://x" })).toBeNull();
  });

  it("names the old pairing and e-mail code routes, and nothing else", () => {
    for (const path of ["/api/auth/pair", "/api/pair", "/api/auth/pairing", "/api/auth/pairing/abc-123", "/api/auth/email/start", "/api/auth/email/verify", "/api/auth/email/app-verify", "/pair/extension", "/api/auth/member-code", "/api/auth/cli-login"]) {
      expect(serverModePairingRoute(path), path).toBe(true);
    }
    for (const path of ["/pair", "/api/auth/session", "/api/auth/logout", "/api/health", "/api/auth/sessions"]) {
      expect(serverModePairingRoute(path), path).toBe(false);
    }
  });

  it("covers every way of remote access local mode has", () => {
    expect(remoteAccessPaths(false).filter((path) => !serverModePairingRoute(path))).toEqual([]);
  });

  it("tells the CLI why there is no pairing code", () => {
    expect(serverModePairingRefusal(404, { code: "server_mode" })).toContain("server mode");
    expect(serverModePairingRefusal(404, { error: "no route" })).toBeNull();
    expect(serverModePairingRefusal(200, {})).toBeNull();
  });
});
