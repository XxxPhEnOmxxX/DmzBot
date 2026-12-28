import { Globe } from "lucide-react";
import { t } from "@/lib/i18n";
import type { MapComputer, MapComputerState } from "../../../shared/map-computer";
import { computerLabel, ComputerScreen } from "../ComputerNode";
import { NODE_NOTE } from "./StudioNodeFrame";

export interface ScreenShow {
  computer: MapComputer;
  state: MapComputerState;
  /** Its newest picture; left out while there is none. */
  url?: string;
  activity?: string;
  onOpen: () => void;
}

/** A bot's computer under what its card says. A click opens it; a picture never starts one. */
export function BotScreen({ show: { computer, state, url, activity, onOpen } }: { show: ScreenShow }) {
  const label = computerLabel(computer, state);
  return <button type="button" tabIndex={-1} data-computer-node={computer.id} onClick={onOpen} title={activity ?? label} aria-label={label} className="absolute inset-x-2 bottom-2 h-[144px] rounded-lg">
    <ComputerScreen frameUrl={url} state={state} activity={activity} className="size-full rounded-lg" />
  </button>;
}

/** Where the last line of the conversation would be, while the bot is on a site. */
export function BrowsingLine({ name, site, onOpen }: { name: string; site: string; onOpen: (opener: HTMLElement, keyboard: boolean) => void }) {
  const label = t("canvas.browsingOpen", { name, site });
  return <button type="button" tabIndex={-1} data-browsing-status onClick={(event) => onOpen(event.currentTarget, event.detail === 0)} title={label} aria-label={label}
    className={`absolute start-[73px] end-3 top-[46px] flex items-center gap-1.5 text-start text-ink-secondary underline-offset-2 hover:text-ink hover:underline touch:before:absolute touch:before:-inset-x-2 touch:before:-inset-y-3 ${NODE_NOTE}`}><Globe size={14} aria-hidden className="shrink-0" /><span dir="ltr" className="truncate">{site}</span></button>;
}
