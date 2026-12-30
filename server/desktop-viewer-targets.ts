import { hasComputer } from "./connections.ts";
import type { DesktopConnection, DesktopTarget } from "./routes/desktop-viewer.ts";
import type { BotRecord } from "./store.ts";

export function desktopViewerTargets(deps: {
  bot: (id: string) => Pick<BotRecord, "cloudBackend" | "connections"> | undefined | null;
  vpsConnection: (botId: string) => DesktopConnection | null | undefined;
}) {
  return {
    /** A desktop opened before the computer was disconnected from the bot is closed, and no other is (2026-12-27-89).
     * A VPS bot inherits no group computer, so its own connection is the whole answer. */
    refusal: (id: string) => {
      const bot = id.startsWith("vps/") ? deps.bot(id.slice(4)) : undefined;
      return bot?.cloudBackend === "vps" && !hasComputer(bot) ? "serverError.computer.connectFirst" as const : null;
    },
    target: (id: string): DesktopTarget | undefined => {
      if (!id.startsWith("vps/")) return;
      const botId = id.slice(4);
      if (deps.bot(botId)?.cloudBackend !== "vps") return;
      return {
        key: id,
        resolve: async () => {
          const connection = deps.vpsConnection(botId);
          if (!connection) throw Object.assign(new Error("VPS viewer is not open"), { status: 409 });
          return connection;
        },
      };
    },
  };
}
