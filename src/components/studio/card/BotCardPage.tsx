import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft } from "lucide-react";
import { t } from "@/lib/i18n";
import { usePhoneLayer } from "@/lib/phone-layers";
import type { OpenWhat } from "@/lib/studio/config/open-nodes";
import type { StudioView } from "../../../../shared/studio";
import type { RenderOpen } from "../open/OpenNode";
import { OpenNodeContext, type StudioConfig } from "../open/studio-config";
import { useLanding } from "../open/use-landing";
import { CardPageContext } from "./card-page";

/** What is open on the map, as a whole page: on a phone there is no node that floats. The bot opened last is the one shown. */
export function BotCardPage({ view, config, render, shown = true, onLeft }: {
  view: StudioView;
  config: StudioConfig;
  render: RenderOpen;
  /** The screen it is in is the one looked at. */
  shown?: boolean;
  /** The person closed the last page: whoever came from a conversation goes back to it. */
  onLeft?: () => void;
}) {
  const all = useSyncExternalStore(config.nodes.subscribe, config.nodes.all), last = [...all].at(-1);
  return last ? <Page key={last[0]} bot={last[0]} what={last[1]} view={view} config={config} render={render} shown={shown} onLeft={onLeft} /> : null;
}

function Page({ bot, what, view, config, render, shown, onLeft }: { bot: string; what: OpenWhat; view: StudioView; config: StudioConfig; render: RenderOpen; shown: boolean; onLeft?: () => void }) {
  const scroller = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null), [slot, setSlot] = useState<HTMLElement | null>(null);
  useLanding(config.asks, { bot, what }, scroller, content);
  const bring = useCallback((element: HTMLElement) => element.scrollIntoView({ block: "nearest" }), []);
  const hold = useMemo(() => ({ slot, side: undefined, config, bring }), [slot, config, bring]);
  const name = view.nodes.find(({ id }) => id === bot)?.name ?? (what === "unit" ? t("studio.organization") : "");
  // A group and the company have no card: their node is the whole page.
  const inCard = what !== "card" && what !== "unit";
  const leave = () => {
    config.nodes.close(bot);
    if (!config.nodes.all().size) onLeft?.();
  };
  const back = () => (inCard ? config.nodes.open(bot, "card") : leave());
  const reading = useSyncExternalStore(config.reading.subscribe, config.reading.close);
  usePhoneLayer(0, shown, leave);
  usePhoneLayer(1, shown && inCard, back);
  usePhoneLayer(2, shown && reading !== undefined, () => reading?.());
  return <section data-bot-page={bot} aria-label={name} className="absolute inset-0 z-30 flex flex-col bg-app text-ink">
    <div className="flex shrink-0 items-center gap-1 border-b border-hairline py-1 pe-3 ps-1">
      <button type="button" data-bot-page-back onClick={back} aria-label={t("studio.step.back")} className="flex size-10 shrink-0 items-center justify-center rounded-md hover:bg-ink/[0.06]"><ArrowLeft size={18} aria-hidden className="rtl:-scale-x-100" /></button>
      <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-5"><bdi>{name}</bdi></h2>
    </div>
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div ref={content} className="flow-root">
        <OpenNodeContext value={hold}>
          {what === "unit" ? render({ bot, what }) : <CardPageContext value={{ open: what, inside: (family) => render({ bot, what: family }) }}>{render({ bot, what: "card" })}</CardPageContext>}
        </OpenNodeContext>
      </div>
    </div>
    {/* The reading card takes the whole page. */}
    <div ref={setSlot} data-bot-page-slot className="pointer-events-none absolute inset-0 *:pointer-events-auto" />
  </section>;
}
