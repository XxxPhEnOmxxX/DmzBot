import { join } from "node:path";

/** The MegaDmz symbol in one ink: a template macOS tints, else white on a dark taskbar and navy on a light one. */
export function trayIconPath(resources, platform, dark) {
  if (platform === "darwin") return join(resources, "trayTemplate.png");
  return join(resources, dark ? "tray-white.png" : "tray-navy.png");
}
