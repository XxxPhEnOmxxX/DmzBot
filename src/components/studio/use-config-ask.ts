import { useEffect, useRef } from "react";
import { t } from "@/lib/i18n";
import { configTarget, type ConfigTarget } from "@/lib/studio/config/targets";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { nodeId, type StudioView } from "../../../shared/studio";

const REREAD_MS = 5_000;

/** Takes the person where a link to a bot's configuration goes (openBotSettings), once the map has that bot. One they do
 * not see opens nothing, and it is said. */
export function useConfigAsk({ view, places, reload, take }: {
  view: StudioView;
  places: ReadonlyMap<string, readonly string[]>;
  reload: () => void;
  /** With the id of its node. */
  take: (bot: string, target: ConfigTarget) => void;
}): void {
  const dispatch = useStoreDispatch(), ask = useStoreSelector((state) => state.configAsk);
  const known = useStoreSelector((state) => state.bots.some((bot) => bot.id === state.configAsk?.botId));
  const latest = useRef(take), read = useRef<{ ask: typeof ask; view: StudioView } | null>(null);
  useEffect(() => { latest.current = take; });
  useEffect(() => {
    if (!ask) return;
    const bot = nodeId("bot", ask.botId), done = () => { dispatch({ type: "configured", ask }); };
    const refuse = () => { dispatch({ type: "error", message: t("studio.config.notSeen") }); done(); };
    if (places.has(bot)) {
      const { section: asked } = ask, target = configTarget(asked, ask), withheld = view.nodes.some(({ id, items }) => id === bot && items === "withheld");
      latest.current(bot, withheld && target.open !== "card" ? { open: "card" } : target);
      done();
      return;
    }
    const again = read.current?.ask === ask;
    if (!known || (again && read.current!.view !== view)) { refuse(); return; }
    // One just made may not be in this reading; the next may also come with nothing new.
    if (!again) { read.current = { ask, view }; reload(); }
    const timer = setTimeout(refuse, REREAD_MS);
    return () => clearTimeout(timer);
  }, [ask, known, places, view, reload, dispatch]);
}
