import { useMemo, type ReactNode } from "react";
import { ChevronsDownUp, ChevronsUpDown, List, Map as MapIcon, Maximize2, type LucideIcon } from "lucide-react";
import type { StudioLink } from "../../../shared/studio";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { inProgress } from "@/lib/studio/bot-state";
import { collapseAll, expandAll, structureOf, treeAt, isWorkLook, type StudioLook, type WorkLook } from "@/lib/studio/detail";
import type { Handed } from "@/lib/studio/lines";
import type { OpenedChoice } from "@/lib/studio/opened";
import type { ConfigTarget } from "@/lib/studio/config/targets";
import type { StudioTree } from "@/lib/studio/tree";
import type { Bot } from "@/state/store";
import type { LocaleKey } from "@/locales";
import type { BotShow } from "./BotNode";
import { FocusPath } from "./FocusPath";
import { LinkLegend, WorkLegend } from "./StudioLines";
import { StudioSearch } from "./StudioSearch";
import type { StudioTarget } from "./use-tree-keys";

const LOOKS: readonly { look: StudioLook; label: LocaleKey; advanced?: true }[] = [
  { look: "structure", label: "studio.look.structure" }, { look: "resources", label: "studio.look.resources", advanced: true },
  { look: "links", label: "studio.look.links", advanced: true }, { look: "activity", label: "studio.look.activity" },
  { look: "demands", label: "studio.look.demands" }, { look: "operation", label: "studio.look.operation" },
];

function Tool({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-label={label} title={label}
    className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><Icon size={16} aria-hidden /></button>;
}

const NO_WORK: readonly WorkLook[] = [];

/** Over the map: how to look at it, the search, what is open, and the way to the place looked at. */
export function StudioTopBar({ listed = false, onListed, history, tree, look, onLook, advanced, focus, bots, links, work, choice, onChoice, onSelect, onGo, settingsOf, withheld, onSetting, workLooks = NO_WORK, children }: {
  /** The list is what shows below, not the map. */
  listed?: boolean;
  /** Left out, there is no list to go to. */
  onListed?: (listed: boolean) => void;
  /** The history view, over the map and the list. */
  history?: { on: boolean; set: (on: boolean) => void };
  /** The whole tree. */
  tree: StudioTree;
  look: StudioLook;
  onLook: (look: StudioLook) => void;
  advanced: boolean;
  focus: string | null;
  bots: ReadonlyMap<string, BotShow>;
  links: readonly StudioLink[];
  /** What bots are doing for one another now. */
  work: readonly Handed[];
  choice: OpenedChoice;
  onChoice: (choice: OpenedChoice) => void;
  onSelect: (key: string) => void;
  onGo: (target: StudioTarget) => void;
  /** The bot in focus, whose settings the search finds too. */
  settingsOf?: Bot;
  withheld?: boolean;
  onSetting?: (bot: string, target: ConfigTarget) => void;
  /** The work views offered now; none with the single line off. */
  workLooks?: readonly WorkLook[];
  /** What the current look has of its own. */
  children?: ReactNode;
}) {
  const reachable = useMemo(() => (listed ? structureOf(tree, advanced) : treeAt(tree, { detail: 4, look, advanced })), [tree, listed, look, advanced]);
  const going = useMemo(() => [...tree.places.keys()].filter((id) => inProgress(bots.get(id)?.state)).length, [tree, bots]);
  const go = (key: string) => { onSelect(key); onGo({ key }); };
  return <div className="flex flex-col gap-1.5 px-3 py-2">
    <div className="flex flex-wrap items-center gap-2">
      {onListed && <button type="button" data-studio-swap onClick={() => { history?.set(false); onListed(!listed); }}
        className="flex h-8 shrink-0 max-md:order-first items-center gap-1.5 whitespace-nowrap rounded-full border border-hairline px-3 text-[13px] text-ink hover:bg-ink/[0.06] touch:h-10">
        {listed ? <MapIcon size={14} aria-hidden /> : <List size={14} aria-hidden />}{t(listed ? "studio.seeMap" : "studio.seeList")}
      </button>}
      {(!listed || workLooks.length > 0) && <div role="group" aria-label={t("studio.look.label")} className="flex max-w-full overflow-x-auto rounded-full bg-ink/[0.05] p-[3px]">
        {LOOKS.filter((one) => (isWorkLook(one.look) ? workLooks.includes(one.look) : listed ? one.look === "structure" : advanced || !one.advanced)).map((one) => <button key={one.look} type="button" data-studio-look={one.look} aria-pressed={!history?.on && one.look === (listed && !isWorkLook(look) ? "structure" : look)} onClick={() => { history?.set(false); onLook(one.look); }}
          className={cn("whitespace-nowrap rounded-full px-3 py-1 text-[13px] leading-[18px] touch:py-[11px]", !history?.on && one.look === (listed && !isWorkLook(look) ? "structure" : look) ? "bg-ink/[0.14] text-ink" : "text-ink-secondary hover:text-ink")}>{t(one.label)}</button>)}
      </div>}
      {history && <button type="button" data-studio-history-tab aria-pressed={history.on} onClick={() => history.set(!history.on)}
        className={cn("h-8 shrink-0 whitespace-nowrap rounded-full border border-hairline px-3 text-[13px] touch:h-10", history.on ? "bg-ink/[0.14] text-ink" : "text-ink-secondary hover:text-ink")}>{t("studio.history.tab")}</button>}
      <StudioSearch tree={reachable} listed={listed} onFind={go} bot={settingsOf} withheld={withheld} onSetting={onSetting} />
      <div className="flex items-center gap-1 max-md:order-first">
        {!listed && !isWorkLook(look) && <Tool icon={Maximize2} label={t("studio.seeAll")} onClick={() => onGo({ all: true })} />}
        {!isWorkLook(look) && <><Tool icon={ChevronsUpDown} label={t("studio.expandAll")} onClick={() => onChoice(expandAll(tree))} />
        <Tool icon={ChevronsDownUp} label={t("studio.collapseAll")} onClick={() => onChoice(collapseAll(tree))} /></>}
      </div>
      {!listed && !isWorkLook(look) && choice.size > 0 && <button type="button" onClick={() => onChoice(new Map())} title={t("studio.followZoomHint")}
        className="whitespace-nowrap rounded-lg px-2 py-1.5 text-[13px] leading-[18px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:py-3">{t("studio.followZoom")}</button>}
      {children && <div data-studio-look-controls className="flex flex-wrap items-center gap-1 max-md:w-full max-md:flex-nowrap max-md:overflow-x-auto max-md:*:shrink-0">{children}</div>}
    </div>
    {/* Always as tall, so that the map does not jump as the pointer goes over it. */}
    {!listed && <div className="flex min-h-[26px] flex-wrap items-center gap-x-4 gap-y-1 touch:min-h-10">
      {focus !== null && tree.nodes.has(focus) ? <FocusPath tree={tree} focus={focus} onGo={go} />
        : look === "links" ? links.length > 0 ? <LinkLegend links={links} /> : <p className="text-[13px] leading-[18px] text-ink-secondary">{t("studio.noLinks")}</p>
        : look === "activity" && <><p className="text-[13px] leading-[18px] text-ink-secondary">{going === 0 ? t("studio.nothingGoing") : going === 1 ? t("studio.goingOne") : t("studio.going", { count: going })}</p><WorkLegend tree={tree} links={links} work={work} /></>}
    </div>}
  </div>;
}
