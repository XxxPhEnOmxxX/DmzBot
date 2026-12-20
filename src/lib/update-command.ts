import type { ServerInstall } from "../types/desktop-bridge";

/** The update command that fits how the server was installed, or null when none fits: DmzBot is not on npm, so a server
 *  that was started from a built package ("other") or whose install is unknown has no command to copy. */
export function updateCommand(install: ServerInstall | null): string | null {
  if (install === "docker") return "git pull && ./update.sh";
  if (install === "source") return "git pull && pnpm install";
  return null;
}
