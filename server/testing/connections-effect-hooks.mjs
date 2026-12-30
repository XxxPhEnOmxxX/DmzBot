// Loaded with --import by a test that asks what a bot gets once connections take effect, before they do (2026-12-27-89):
// the server it starts reads server/connections.ts with what is connected deciding. Nothing else in it changes. Once that
// file reads so by itself, the line it looks for is gone, and this file goes with it.
import { registerHooks } from "node:module";

const today = "= readBy(() => true);";

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (!url.endsWith("/server/connections.ts")) return loaded;
    const source = String(loaded.source);
    if (!source.includes(today)) throw new Error("server/connections.ts no longer reads as this stand-in expects");
    return { ...loaded, source: source.replace(today, "= readBy((bot, id) => (bot.connections ?? []).includes(id));") };
  },
});
