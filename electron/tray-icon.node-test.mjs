import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { trayIconPath } from "./tray-icon.mjs";

const resources = join(dirname(fileURLToPath(import.meta.url)), "resources");

test("macOS draws the MegaDmz symbol in one ink as a template the menu bar tints", () => {
  assert.equal(basename(trayIconPath(resources, "darwin", true)), "trayTemplate.png");
  assert.equal(trayIconPath(resources, "darwin", false), trayIconPath(resources, "darwin", true));
});

test("Windows and Linux draw the white symbol on a dark taskbar and the navy one on a light taskbar", () => {
  for (const platform of ["win32", "linux"]) {
    assert.equal(basename(trayIconPath(resources, platform, true)), "tray-white.png");
    assert.equal(basename(trayIconPath(resources, platform, false)), "tray-navy.png");
  }
});

test("every tray icon ships with its @2x", () => {
  for (const name of ["trayTemplate", "tray-white", "tray-navy"]) {
    assert.ok(existsSync(join(resources, `${name}.png`)), name);
    assert.ok(existsSync(join(resources, `${name}@2x.png`)), `${name}@2x`);
  }
});
