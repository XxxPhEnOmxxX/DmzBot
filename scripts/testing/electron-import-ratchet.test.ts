// What code outside the desktop app still takes from electron/. The desktop app goes away (2026-12-14-26, passo 6), so
// each list is closed: a module leaves it when its last importer does, and none joins.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const ALLOWED = {
  server: [
    "android-transport.mjs",
    "boat-sign-in-store.mjs",
    "bot-link-address.mjs",
    "bot-link-main.mjs",
    "browser-pane-wire.mjs",
    "cloud-send-parts.mjs",
    "cloud-sync-rules.mjs",
    "computer-sharing.mjs",
    "device-link.mjs",
    "launch-probes.mjs",
    "lending-target.mjs",
    "lent-screen-tools.mjs",
    "onboarding-record.mjs",
    "one-home-main.mjs",
    "own-places.mjs",
    "paced-typing.mjs",
    "personal-secrets.mjs",
    "place-chat-main.mjs",
    "place-move-main.mjs",
    "place-move.mjs",
    "places-together.mjs",
    "secure-credential-state.mjs",
    "server-address.mjs",
    "tailnet.mjs",
    "talk-server.mjs",
    "two-places-main.mjs",
  ],
  shared: [
    "app-link.mjs",
    "update-source.mjs",
  ],
  src: [
    "app-link.mjs",
    "chrome-rail.mjs",
    "cloud-list.mjs",
    "cloud-operation.mjs",
    "cloud-rail.mjs",
    "cloud-send-parts.mjs",
    "cloud-send.mjs",
    "company-backups.mjs",
    "computer-sharing.mjs",
    "desktop-notifications.mjs",
    "desktop-prefs.mjs",
    "home-window.mjs",
    "managed-desktop.mjs",
    "onboarding-record.mjs",
    "one-home.mjs",
    "organization-branding.mjs",
    "place-look.mjs",
    "place-reach.mjs",
    "places-together.mjs",
    "server-address.mjs",
    "server-probe.mjs",
    "server-status.mjs",
    "talk-shortcut.mjs",
    "update-all-run.mjs",
  ],
  scripts: [
    "app-frame-guard.mjs",
    "app-permissions.mjs",
    "cloud-list.mjs",
    "cloud-logins.mjs",
    "cloud-rail.mjs",
    "company-backup-schedule.mjs",
    "company-backups.mjs",
    "computer-sharing.mjs",
    "lending-activity-window.mjs",
    "lending-indicator.mjs",
    "linux-gpu.mjs",
    "managed-desktop.mjs",
    "menu.mjs",
    "organization-entry.mjs",
    "own-home-main.mjs",
    "package-install-command.mjs",
    "place-look.mjs",
    "screen-preview.cjs",
    "server-address.mjs",
    "server-boot-probe.mjs",
    "server-supervisor.mjs",
    "speech-transcript.mjs",
    "startup-screen.mjs",
    "system-tray.mjs",
    "tailnet.mjs",
    "tailscale-check.mjs",
    "talk-panel.mjs",
    "talk-session.mjs",
    "update-source.mjs",
  ],
};

const SPECIFIER = /(?:\bfrom\s+|\bimport\(\s*|\bimport\s+|\bvi\.mock\(\s*)["']((?:\.\.?\/)[^"']+)["']/g;

/** The relative imports of every tracked module under `root`, resolved from the repository's root. */
function imports(root: string): { file: string; target: string }[] {
  const tracked = execFileSync("git", ["ls-files", root], { cwd: ROOT, encoding: "utf8" }).split("\n");
  return tracked
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
    .flatMap((file) =>
      [...readFileSync(path.join(ROOT, file), "utf8").matchAll(SPECIFIER)].map((match) => ({
        file,
        target: path.posix.join(path.posix.dirname(file), match[1]!),
      })),
    );
}

describe("imports of electron/ from outside the desktop app", () => {
  it.each(Object.entries(ALLOWED))("%s/ takes only the listed modules", (root, allowed) => {
    const taken = imports(root).flatMap(({ target }) => (target.startsWith("electron/") ? [target.slice("electron/".length)] : []));
    expect([...new Set(taken)].sort()).toEqual(allowed);
  });

  it("packs in the desktop app every shared/ module the desktop app runs", () => {
    const packed = readFileSync(path.join(ROOT, "electron-builder.yml"), "utf8");
    const needed = imports("electron")
      .filter(({ file }) => /\.[cm]js$/.test(file) && !/\.(?:test|node-test)\./.test(file))
      .flatMap(({ target }) => (target.startsWith("shared/") ? [target] : []));
    expect(needed.length).toBeGreaterThan(0);
    expect([...new Set(needed)].filter((target) => !packed.includes(`\n  - ${target}\n`))).toEqual([]);
  });
});
