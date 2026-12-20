import { describe, expect, it } from "vitest";

import { remoteAccessPaths } from "../cloud-team-policy.ts";
import { findRoute } from "./route-gate.ts";
import { startRefusal } from "./server-mode.ts";

const good = { DMZ_PUBLIC_URL: "https://dmz.example.test" };

describe("the start of a server", () => {
  it("starts with a public https address and nothing else asked", () => {
    expect(startRefusal(good)).toBeNull();
  });

  it("still starts an install whose compose file says DMZ_MODE=server, spaces and all", () => {
    expect(startRefusal({ ...good, DMZ_MODE: "server" })).toBeNull();
    expect(startRefusal({ ...good, DMZ_MODE: " server\n" })).toBeNull();
  });

  it.each(["xyz", "Server", "local", "1"])("refuses DMZ_MODE=%s, names the variable and says what to set", (value) => {
    const refusal = startRefusal({ ...good, DMZ_MODE: value });
    expect(refusal).toContain("DMZ_MODE");
    expect(refusal).toContain("Set DMZ_MODE=server");
    expect(refusal).not.toContain("local mode");
  });

  it.each([
    ["a desktop child", { DMZ_DESKTOP_PARENT: "1" }, "DMZ_DESKTOP_PARENT"],
    ["owner loopback trust", { DMZ_LOOPBACK_TRUST: " Owner " }, "DMZ_LOOPBACK_TRUST"],
    ["service loopback trust", { DMZ_LOOPBACK_TRUST: "service" }, "DMZ_LOOPBACK_TRUST"],
    ["any other loopback trust", { DMZ_LOOPBACK_TRUST: "none" }, "DMZ_LOOPBACK_TRUST"],
    ["no public address", { DMZ_PUBLIC_URL: undefined }, "DMZ_PUBLIC_URL"],
    ["a plain http address", { DMZ_PUBLIC_URL: "http://dmz.example.test" }, "DMZ_PUBLIC_URL"],
    ["an unreadable address", { DMZ_PUBLIC_URL: "dmz.example.test" }, "DMZ_PUBLIC_URL"],
  ])("refuses %s and says what to change", (_label, env, variable) => {
    const refusal = startRefusal({ ...good, ...env });
    expect(refusal).toContain(variable);
    expect(refusal).not.toContain("local mode");
  });

  it("has no local mode to fall back to: an environment with none of it is refused for the address alone", () => {
    expect(startRefusal({})).toContain("DMZ_PUBLIC_URL");
  });

  it("refuses every path that would open a remote-access session (pairing, email, member code, CLI login)", () => {
    expect(remoteAccessPaths().filter((path) => findRoute("POST", path)?.rule !== "off")).toEqual([]);
  });
});
