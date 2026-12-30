import { useSyncExternalStore } from "react";
import { ArrowLeft } from "lucide-react";
import { t } from "@/lib/i18n";
import type { StudioView } from "../../../../shared/studio";
import type { RenderOpen } from "../open/OpenNode";
import type { StudioConfig } from "../open/studio-config";
import { CardPageContext } from "./card-page";

/** What is open on the map, as a whole page: on a phone there is no node that floats. The bot opened last is the one shown. */
export function BotCardPage({ view, config, render }: { view: StudioView; config: StudioConfig; render: RenderOpen }) {
  const all = useSyncExternalStore(config.nodes.subscribe, config.nodes.all), last = [...all].at(-1);
  if (!last) return null;
  const [bot, what] = last, name = view.nodes.find(({ id }) => id === bot)?.name ?? "";
  const back = () => (what === "card" ? config.nodes.close(bot) : config.nodes.open(bot, "card"));
  return <section data-bot-page={bot} aria-label={name} className="absolute inset-0 z-30 flex flex-col bg-app text-ink">
    <div className="flex shrink-0 items-center gap-1 border-b border-hairline py-1 pe-3 ps-1">
      <button type="button" data-bot-page-back onClick={back} aria-label={t("studio.step.back")} className="flex size-10 shrink-0 items-center justify-center rounded-md hover:bg-ink/[0.06]"><ArrowLeft size={18} aria-hidden className="rtl:-scale-x-100" /></button>
      <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-5"><bdi>{name}</bdi></h2>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <CardPageContext value={{ open: what, inside: (family) => render({ bot, what: family }) }}>{render({ bot, what: "card" })}</CardPageContext>
    </div>
  </section>;
}
