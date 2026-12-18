import type { DesktopConnection, DesktopTarget } from "./routes/desktop-viewer.ts";

export function desktopViewerTargets(deps: {
  bot: (id: string) => { cloudBackend?: string } | undefined | null;
  vpsConnection: (botId: string) => DesktopConnection | null | undefined;
}): { target: (id: string) => DesktopTarget | undefined } {
  return {
    target: (id) => {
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
