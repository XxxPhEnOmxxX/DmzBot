import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { boxWanted, cloudRole, detectBox, podmanContainer, serverImage } from "./detect.ts";

const tools = (found: Record<string, string>) => (name: string) => found[name] ?? null;

describe("deciding whether turns are boxed", () => {
  it("is tried by default on every server, and DMZ_BOT_BOX=0 alone turns it off", () => {
    expect(boxWanted({})).toBe("default");
    expect(boxWanted({ DMZ_BOT_BOX: "0" })).toBe("off");
    expect(boxWanted({ DMZ_BOT_BOX: "off" })).toBe("off");
    expect(boxWanted({ DMZ_BOT_BOX: "1" })).toBe("on");
    expect(boxWanted({ DMZ_BOT_BOX: "bwrap" })).toBe("on");
    expect(cloudRole({ DMZ_CLOUD_ROLE: "home" })).toBe(true);
    expect(cloudRole({ DMZ_CLOUD_ROLE: "team" })).toBe(true);
    expect(cloudRole({})).toBe(false);
    const working = { platform: "linux" as const, probe: () => true, which: tools({ bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" }) };
    // A server run from source has no marker at all: the box is still expected there (ADR 0024, 4.1).
    expect(detectBox({ env: {}, ...working }).box).toBe("bwrap");
    expect(detectBox({ env: { DMZ_BOT_BOX: "0" }, ...working })).toEqual({ box: "off", reason: "switched-off", tools: null });
    expect(detectBox({ env: { DMZ_CLOUD_ROLE: "home" }, ...working })).toEqual({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" } });
    expect(detectBox({ env: { DMZ_CLOUD_ROLE: "home", DMZ_BOT_BOX: "0" }, ...working })).toEqual({ box: "off", reason: "switched-off", tools: null });
    expect(detectBox({ env: { DMZ_BOT_BOX: "1" }, ...working }).box).toBe("bwrap");
  });

  it("tries the box by default in the server image (DMZ_SERVER_IMAGE=1), takes `required` as on", () => {
    const working = { platform: "linux" as const, probe: () => true, which: tools({ bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" }) };
    const refusing = { platform: "linux" as const, probe: () => false, which: tools({ bwrap: "/usr/bin/bwrap" }) };
    expect(serverImage({ DMZ_SERVER_IMAGE: "1" })).toBe(true);
    expect(serverImage({ DMZ_IMAGE: "server" })).toBe(true);
    // An install's .env names the image in DMZ_IMAGE; loaded into the container, it never hides the image's own marker.
    expect(serverImage({ DMZ_SERVER_IMAGE: "1", DMZ_IMAGE: "ghcr.io/xxxphenomxxx/dmzbot:v0.1.186" })).toBe(true);
    expect(serverImage({ DMZ_IMAGE: "ghcr.io/xxxphenomxxx/dmzbot:v0.1.186" })).toBe(false);
    expect(serverImage({ DMZ_IMAGE: "ghcr.io/xxxphenomxxx/dmzbot:v0.1.182" })).toBe(false);
    expect(boxWanted({ DMZ_BOT_BOX: "required" })).toBe("required");
    expect(boxWanted({ DMZ_BOT_BOX: " Required " })).toBe("required");
    expect(detectBox({ env: { DMZ_IMAGE: "server" }, ...working }).box).toBe("bwrap");
    expect(detectBox({ env: { DMZ_IMAGE: "server" }, ...refusing })).toEqual({ box: "off", reason: "userns-refused", tools: null });
    expect(detectBox({ env: { DMZ_IMAGE: "server", DMZ_BOT_BOX: "0" }, ...working })).toEqual({ box: "off", reason: "switched-off", tools: null });
    expect(detectBox({ env: { DMZ_BOT_BOX: "required" }, ...working }).box).toBe("bwrap");
    expect(detectBox({ env: { DMZ_BOT_BOX: "required" }, ...refusing }).reason).toBe("userns-refused");
  });

  it("does not try the box by itself in the server image under Podman; DMZ_BOT_BOX=1 or required still do", () => {
    const working = { platform: "linux" as const, probe: () => true, which: tools({ bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" }) };
    expect(podmanContainer({ container: "podman" })).toBe(true);
    expect(podmanContainer({ DMZ_PODMAN_SERVICE: "/home/maus/dmzbot" })).toBe(false);
    expect(podmanContainer({ container: "docker" })).toBe(false);
    expect(detectBox({ env: { DMZ_SERVER_IMAGE: "1", container: "podman" }, ...working })).toEqual({ box: "off", reason: "podman", tools: null });
    expect(detectBox({ env: { DMZ_SERVER_IMAGE: "1", container: "podman", DMZ_BOT_BOX: "1" }, ...working }).box).toBe("bwrap");
    expect(detectBox({ env: { DMZ_SERVER_IMAGE: "1", container: "podman", DMZ_BOT_BOX: "required" }, ...working }).box).toBe("bwrap");
    expect(detectBox({ env: { DMZ_CLOUD_ROLE: "home", container: "podman" }, ...working }).box).toBe("bwrap");
    // Run from source inside a Podman container, with no image marker: tried like any other server.
    expect(detectBox({ env: { container: "podman" }, ...working }).box).toBe("bwrap");
  });

  it("never runs unboxed turns by surprise: no bwrap, a refusing kernel or another platform report off with the reason", () => {
    const env = { DMZ_CLOUD_ROLE: "home" };
    expect(detectBox({ env, platform: "darwin", probe: () => true, which: tools({ bwrap: "/x" }) })).toEqual({ box: "off", reason: "not-linux", tools: null });
    expect(detectBox({ env, platform: "linux", probe: () => true, which: tools({}) })).toEqual({ box: "off", reason: "no-bwrap", tools: null });
    expect(detectBox({ env, platform: "linux", probe: () => false, which: tools({ bwrap: "/usr/bin/bwrap" }) })).toEqual({ box: "off", reason: "userns-refused", tools: null });
    expect(detectBox({ env, platform: "linux", probe: () => true, which: tools({ bwrap: "/usr/bin/bwrap" }) }).tools).toEqual({ bwrap: "/usr/bin/bwrap", socat: null });
  });
});

describe("switching the box off", () => {
  const root = join(import.meta.dirname, "..", "..");
  const tracked = (...paths: string[]) => execFileSync("git", ["ls-files", "--", ...paths], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const read = (path: string) => readFileSync(join(root, path), "utf8");

  it("is the operator's alone: nothing that installs or ships the server sets DMZ_BOT_BOX off", () => {
    const sets = /^\s*(?:-\s*)?(?:ENV\s+|export\s+)?DMZ_BOT_BOX\s*[:= ]\s*["']?(?:0|off|false|no)\b|-e\s+DMZ_BOT_BOX=(?:0|off|false|no)\b/m;
    expect(tracked("deploy", "Dockerfile", ".env*").filter((path) => sets.test(read(path)))).toEqual([]);
  });

  it("in code is only the test launchers' and the development server's", () => {
    const assigns = /DMZ_BOT_BOX["']?\s*(?::|=|\?\?=|\|\|=)[^\n;,]*["'](?:0|off|false|no)["']/;
    const code = tracked("server", "scripts", "shared", "src").filter((path) => /\.(ts|tsx|mjs|cjs)$/.test(path) && !/\.test\.[a-z]+$/.test(path));
    expect(code.filter((path) => assigns.test(read(path)))).toEqual(["server/dev-server-env.ts", "server/testing/fixture-fetch.ts"]);
  });
});
