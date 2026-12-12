import { describe, expect, it } from "vitest";

import { boxWanted, cloudRole, detectBox, podmanContainer, serverImage } from "./detect.ts";

const tools = (found: Record<string, string>) => (name: string) => found[name] ?? null;

describe("deciding whether turns are boxed", () => {
  it("is on by default on a Cloud home, off everywhere else, and DMZ_BOT_BOX decides either way", () => {
    expect(boxWanted({})).toBe("default");
    expect(boxWanted({ DMZ_BOT_BOX: "0" })).toBe("off");
    expect(boxWanted({ DMZ_BOT_BOX: "off" })).toBe("off");
    expect(boxWanted({ DMZ_BOT_BOX: "1" })).toBe("on");
    expect(boxWanted({ DMZ_BOT_BOX: "bwrap" })).toBe("on");
    expect(cloudRole({ DMZ_CLOUD_ROLE: "home" })).toBe(true);
    expect(cloudRole({ DMZ_CLOUD_ROLE: "team" })).toBe(true);
    expect(cloudRole({})).toBe(false);
    const working = { platform: "linux" as const, probe: () => true, which: tools({ bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" }) };
    expect(detectBox({ env: {}, ...working })).toEqual({ box: "off", reason: "not-cloud", tools: null });
    expect(detectBox({ env: { DMZ_CLOUD_ROLE: "home" }, ...working })).toEqual({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" } });
    expect(detectBox({ env: { DMZ_CLOUD_ROLE: "home", DMZ_BOT_BOX: "0" }, ...working })).toEqual({ box: "off", reason: "switched-off", tools: null });
    expect(detectBox({ env: { DMZ_BOT_BOX: "1" }, ...working }).box).toBe("bwrap");
  });

  it("tries the box by default in the server image (DMZ_SERVER_IMAGE=1), takes `required` as on, and leaves every other place alone", () => {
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
    // The desktop app and a server run from source: no bwrap is even looked for.
    let looked = false;
    expect(detectBox({ env: {}, platform: "linux", probe: () => true, which: () => { looked = true; return "/usr/bin/bwrap"; } })).toEqual({ box: "off", reason: "not-cloud", tools: null });
    expect(looked).toBe(false);
  });

  it("does not try the box by itself in the server image under Podman; DMZ_BOT_BOX=1 or required still do", () => {
    const working = { platform: "linux" as const, probe: () => true, which: tools({ bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" }) };
    expect(podmanContainer({ container: "podman" })).toBe(true);
    expect(podmanContainer({ DMZ_PODMAN_SERVICE: "/home/maus/dmzbot" })).toBe(true);
    expect(podmanContainer({ container: "docker" })).toBe(false);
    expect(detectBox({ env: { DMZ_SERVER_IMAGE: "1", container: "podman" }, ...working })).toEqual({ box: "off", reason: "podman", tools: null });
    expect(detectBox({ env: { DMZ_SERVER_IMAGE: "1", DMZ_PODMAN_SERVICE: "/srv/dmz" }, ...working })).toEqual({ box: "off", reason: "podman", tools: null });
    expect(detectBox({ env: { DMZ_SERVER_IMAGE: "1", container: "podman", DMZ_BOT_BOX: "1" }, ...working }).box).toBe("bwrap");
    expect(detectBox({ env: { DMZ_SERVER_IMAGE: "1", container: "podman", DMZ_BOT_BOX: "required" }, ...working }).box).toBe("bwrap");
    expect(detectBox({ env: { DMZ_CLOUD_ROLE: "home", container: "podman" }, ...working }).box).toBe("bwrap");
  });

  it("never runs unboxed turns by surprise: no bwrap, a refusing kernel or another platform report off with the reason", () => {
    const env = { DMZ_CLOUD_ROLE: "home" };
    expect(detectBox({ env, platform: "darwin", probe: () => true, which: tools({ bwrap: "/x" }) })).toEqual({ box: "off", reason: "not-linux", tools: null });
    expect(detectBox({ env, platform: "linux", probe: () => true, which: tools({}) })).toEqual({ box: "off", reason: "no-bwrap", tools: null });
    expect(detectBox({ env, platform: "linux", probe: () => false, which: tools({ bwrap: "/usr/bin/bwrap" }) })).toEqual({ box: "off", reason: "userns-refused", tools: null });
    expect(detectBox({ env, platform: "linux", probe: () => true, which: tools({ bwrap: "/usr/bin/bwrap" }) }).tools).toEqual({ bwrap: "/usr/bin/bwrap", socat: null });
  });
});
