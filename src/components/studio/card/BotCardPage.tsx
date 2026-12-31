import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { ArrowLeft } from "lucide-react";
import { t } from "@/lib/i18n";
import { usePhoneLayer } from "@/lib/phone-layers";
import type { OpenWhat } from "@/lib/studio/config/open-nodes";
import type { StudioView } from "../../../../shared/studio";
import type { RenderOpen } from "../open/OpenNode";
import { OpenNodeContext, type StudioConfig } from "../open/studio-config";
import { useLanding } from "../open/use-landing";
import { CardPageContext } from "./card-page";

/** Toasts and windows over the page stay in reach. */
const ON_TOP = "[data-shell-error], [data-notice-toast], [role=dialog], [role=alertdialog], :has(> [role=dialog])";

/** Takes what the page covers out of the keyboard's and the reader's reach. Returns how to give it back. */
function cover(page: Element): () => void {
  const covered: HTMLElement[] = [];
  for (let at = page; at !== document.body && at.parentElement; at = at.parentElement) {
    for (const beside of at.parentElement.children as HTMLCollectionOf<HTMLElement>) {
      if (beside !== at && !beside.inert && !beside.matches(ON_TOP)) { beside.inert = true; covered.push(beside); }
    }
  }
  return () => { for (const one of covered) one.inert = false; };
}

/** While the page is the one looked at, what it covers is out of reach and the focus is in it; closing it gives the focus
 * back. Runs before what takes the focus to a row, which has the last word. */
function useTakesOver(page: RefObject<HTMLElement | null>, first: RefObject<HTMLElement | null>, shown: boolean, bot: string): void {
  const [from] = useState(() => document.activeElement as HTMLElement | null);
  useLayoutEffect(() => {
    if (!shown) return;
    const uncover = cover(page.current!);
    if (!page.current!.contains(document.activeElement)) first.current!.focus({ preventScroll: true });
    return uncover;
  }, [page, first, shown]);
  // After the cleanup above: nothing is inert by then.
  useLayoutEffect(() => () => {
    const back = from?.isConnected && from !== document.body ? from : document.querySelector<HTMLElement>(`[data-studio-row][data-key$="/${bot}"]`);
    back?.focus({ preventScroll: true });
  }, [from, bot]);
}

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
  const page = useRef<HTMLElement>(null), leaving = useRef<HTMLButtonElement>(null);
  useTakesOver(page, leaving, shown, bot);
  useLanding(config.asks, { bot, what }, scroller, content);
  const bring = useCallback((element: HTMLElement) => element.scrollIntoView({ block: "nearest" }), []);
  const hold = useMemo(() => ({ slot, side: undefined, config, bring }), [slot, config, bring]);
  const name = view.nodes.find(({ id }) => id === bot)?.name ?? (what === "unit" ? t("studio.organization") : "");
  // A group, the company, a channel and a person have no card: their node is the whole page.
  const whole = what === "unit" || what === "channel" || what === "person", inCard = what !== "card" && !whole;
  const leave = () => {
    config.nodes.close(bot);
    if (!config.nodes.all().size) onLeft?.();
  };
  const back = () => (inCard ? config.nodes.open(bot, "card") : leave());
  const reading = useSyncExternalStore(config.reading.subscribe, config.reading.close);
  usePhoneLayer(0, shown, leave);
  usePhoneLayer(1, shown && inCard, back);
  usePhoneLayer(2, shown && reading !== undefined, () => reading?.());
  return <section ref={page} data-bot-page={bot} aria-label={name} className="fixed inset-0 z-40 flex flex-col bg-app text-ink">
    <div className="flex shrink-0 items-center gap-1 border-b border-hairline py-1 pe-3 ps-1">
      <button ref={leaving} type="button" data-bot-page-back onClick={back} aria-label={t("studio.step.back")} className="flex size-10 shrink-0 items-center justify-center rounded-md hover:bg-ink/[0.06]"><ArrowLeft size={18} aria-hidden className="rtl:-scale-x-100" /></button>
      <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-5"><bdi>{name}</bdi></h2>
    </div>
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div ref={content} className="flow-root">
        <OpenNodeContext value={hold}>
          {whole ? render({ bot, what }) : <CardPageContext value={{ open: what, inside: (family) => render({ bot, what: family }) }}>{render({ bot, what: "card" })}</CardPageContext>}
        </OpenNodeContext>
      </div>
    </div>
    {/* The reading card takes the whole page. */}
    <div ref={setSlot} data-bot-page-slot className="pointer-events-none absolute inset-0 *:pointer-events-auto" />
  </section>;
}
