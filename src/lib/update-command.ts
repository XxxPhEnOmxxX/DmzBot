import type { ServerInstall } from "../../electron/server-status.mjs";

/** The update command that fits how the server was installed, or null when none fits: DmzBot is not on npm, so a server
 *  that was started from a package ("global", "npx") or whose install is unknown has no command to copy. */
export function updateCommand(install: ServerInstall | null): string | null {
  if (install === "docker") return "git pull && ./update.sh";
  // The rootless Podman service's own update.sh, in the folder its installer uses unless told another.
  if (install === "podman-service") return "~/.local/share/dmzbot/update.sh";
  if (install === "source") return "git pull && pnpm install";
  return null;
}
