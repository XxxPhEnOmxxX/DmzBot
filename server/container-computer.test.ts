import { describe, expect, it } from "vitest";

import {
  BASE_IMAGE,
  BASE_IMAGE_DIGEST,
  BASE_IMAGE_LABEL,
  CUA_DRIVER_VERSION,
  CUA_EXECUTABLE,
  CUA_SOCKET,
  DRIVER_LABEL,
  IMAGE_LAYER_LABEL,
  IMAGE_LAYER_VERSION,
  MANAGED_LABEL,
  imageLabelsMatch,
  managedImageDockerfile,
  wholeScreenshot,
} from "./container-computer.ts";

describe("Cua integration", () => {
  it("builds an exact, checksum-verified Cua Driver 0.58.1 image", () => {
    const dockerfile = managedImageDockerfile();
    expect(BASE_IMAGE).toMatch(/@sha256:[a-f0-9]{64}$/);
    expect(dockerfile).toContain(`FROM ${BASE_IMAGE}`);
    expect(dockerfile).toContain("cua_driver-0.58.1-py3-none-manylinux_2_31_x86_64.whl");
    expect(dockerfile).toContain("cua_driver-0.58.1-py3-none-manylinux_2_31_aarch64.whl");
    expect(dockerfile).not.toContain("/tmp/cua-driver.whl");
    expect(dockerfile).toContain("sha256sum -c -");
    expect(dockerfile).toContain(`install -D -m 0755 "$driver_bin" ${CUA_EXECUTABLE}`);
    expect(dockerfile).toContain(`cua-driver ${CUA_DRIVER_VERSION}`);
    expect(dockerfile).toContain(`serve --socket ${CUA_SOCKET} --permission-mode standard`);
    expect(dockerfile).toContain("CUA_DRIVER_RS_TELEMETRY_ENABLED=false CUA_DRIVER_RS_UPDATE_CHECK=false");
    // 0.37.0 waits 800 ms after every foreground key, click or scroll for a window it might open, and glides its agent cursor
    // for about 0.6 s before each pixel action; plain logs feed desktop_error.
    expect(dockerfile).toContain(`CUA_DRIVER_WINDOW_CHANGE_TIMEOUT_MS=200 NO_COLOR=1 ${CUA_EXECUTABLE} serve`);
    // Without the grant every browser_prepare existing_profile is refused (browser_consent_required) and the bot asks the person to authorize it.
    expect(dockerfile).toContain(`--permission-mode standard --grant existing-profile --cursor-reduced-motion on'`);
    expect(dockerfile).toContain("prepare-dmzbot-workspace.sh");
    expect(dockerfile).toContain('if ! chmod 0700 "$workspace"');
    expect(dockerfile).toContain('test -r "$directory" && test -w "$directory" && test -x "$directory"');
    expect(dockerfile).toContain('migrate_profile "$HOME/.config/google-chrome" "$profiles/google-chrome"');
    expect(dockerfile).toContain('migrate_profile "$HOME/.config/chromium" "$profiles/chromium"');
    expect(dockerfile).toContain('migrate_profile "$HOME/.mozilla" "$profiles/mozilla"');
    expect(dockerfile).toContain('migrate_profile "$HOME/.local" "$apps/local"');
    expect(dockerfile).toContain("cp -an");
    expect(dockerfile).toContain("unmerged-");
    expect(dockerfile).toContain("SingletonLock");
    expect(dockerfile).toContain(`${IMAGE_LAYER_LABEL}="${IMAGE_LAYER_VERSION}"`);
    expect(dockerfile).toContain("did not become ready within 45 seconds");
    expect(dockerfile).not.toContain("while ! DISPLAY=:1 xset q");
  });

  it("installs checksum-pinned Japanese fonts and their license before the desktop starts", () => {
    const dockerfile = managedImageDockerfile();
    expect(dockerfile).toContain("NotoSansCJKjp-Regular.otf");
    expect(dockerfile).toContain("68a3fc98800b2a27b371f2fb79991daf3633bd89309d4ffaa6946fd587f375b5");
    expect(dockerfile).toContain("6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2");
    expect(dockerfile).toContain("/usr/local/share/licenses/noto-cjk/OFL.txt");
    expect(dockerfile).toContain("fc-cache -f");
    expect(IMAGE_LAYER_VERSION).toBe("10");
  });

  it("starts the driver's Chrome without its own sandbox inside the hardened container", () => {
    // Without it Chrome exits with code 21 ("Failed to move to new namespace"): see the start-script comment.
    const dockerfile = managedImageDockerfile();
    const exec = dockerfile.split("\n").find((line) => line.includes(`${CUA_EXECUTABLE} serve`));
    expect(exec).toContain("exec env CUA_DRIVER_BROWSER_NO_SANDBOX=1 ");
  });

  it("rejects a zero-byte OpenSSL base image before the wheel download needs curl", () => {
    const dockerfile = managedImageDockerfile();
    expect(dockerfile).toContain('"/lib/$lib_triplet/libssl.so.3"');
    expect(dockerfile).toContain('"/lib/$lib_triplet/libcrypto.so.3"');
    expect(dockerfile).toContain("[ ! -s \"$ssl_lib\" ]");
    expect(dockerfile).toContain("is zero bytes, so curl cannot start");
    const gate = dockerfile.indexOf('[ ! -s "$ssl_lib" ]');
    const fetch = dockerfile.indexOf("curl -fsSL");
    expect(gate).toBeGreaterThan(-1);
    expect(fetch).toBeGreaterThan(gate);
  });

  it("accepts only an image with every label of this release", () => {
    const labels = {
      [MANAGED_LABEL]: "1",
      [DRIVER_LABEL]: CUA_DRIVER_VERSION,
      [BASE_IMAGE_LABEL]: BASE_IMAGE_DIGEST,
      [IMAGE_LAYER_LABEL]: IMAGE_LAYER_VERSION,
    };
    expect(imageLabelsMatch(labels)).toBe(true);
    for (const label of Object.keys(labels)) expect(imageLabelsMatch({ ...labels, [label]: "old" }), label).toBe(false);
    expect(imageLabelsMatch(undefined)).toBe(false);
  });

  it("never takes a truncated screenshot for a whole one", () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(600), Buffer.from("IEND", "ascii")]);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(600), Buffer.from([0xff, 0xd9])]);
    expect(wholeScreenshot(png)).toEqual({ ok: true, mime: "image/png" });
    expect(wholeScreenshot(jpeg)).toEqual({ ok: true, mime: "image/jpeg" });
    expect(wholeScreenshot(png.subarray(0, 590)).ok).toBe(false);
    expect(wholeScreenshot(jpeg.subarray(0, 590)).ok).toBe(false);
    expect(wholeScreenshot(png.subarray(0, 100)).ok).toBe(false);
  });
});
