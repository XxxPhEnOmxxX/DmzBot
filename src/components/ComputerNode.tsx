import { Loader2, Moon, MonitorOff, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { MapComputer, MapComputerState } from "../../shared/map-computer";

const STATE_LABEL: Record<MapComputerState, LocaleKey> = {
  starting: "mapComputer.state.starting",
  working: "mapComputer.state.working",
  idle: "mapComputer.state.idle",
  asleep: "mapComputer.state.asleep",
  off: "mapComputer.state.off",
  problem: "mapComputer.state.problem",
};
const STATE_DOT: Record<MapComputerState, string> = {
  starting: "bg-warning",
  working: "bg-success",
  idle: "bg-sky-400",
  asleep: "bg-white/35",
  off: "bg-white/25",
  problem: "bg-danger",
};

const computerName = (computer: MapComputer) => (computer.kind === "team" ? computer.name : t("mapComputer.botComputer", { name: computer.name }));
export const computerLabel = (computer: MapComputer, state: MapComputerState) => t("mapComputer.open", { name: computerName(computer), state: t(STATE_LABEL[state]) });

/** What a computer's screen shows now, or why it shows nothing. */
export function ComputerScreen({ frameUrl, state, activity, className }: { frameUrl?: string; state: MapComputerState; activity?: string; className?: string }) {
  const live = state === "working";
  return <span className={cn("relative block overflow-hidden bg-[#06070b] [contain:paint]", className)}>
    {frameUrl
      ? <img src={frameUrl} alt="" draggable={false} decoding="async" className={cn("size-full object-cover", state === "asleep" || state === "off" ? "opacity-40 grayscale" : "")} />
      : <span className="flex size-full flex-col items-center justify-center gap-2 bg-[radial-gradient(circle_at_50%_40%,#1b2030,#06070b_70%)] text-[12px] leading-4 text-white/70">
        {state === "starting" ? <Loader2 size={20} className="animate-spin motion-reduce:animate-none" /> : state === "asleep" ? <Moon size={20} /> : state === "problem" ? <TriangleAlert size={20} /> : <MonitorOff size={20} />}
        {t(state === "starting" ? "mapComputer.empty.starting" : state === "asleep" ? "mapComputer.empty.asleep" : state === "problem" ? "mapComputer.empty.problem" : state === "off" ? "mapComputer.empty.off" : "mapComputer.empty.waiting")}
      </span>}
    <span className="absolute start-2 top-2 flex items-center gap-1.5 rounded-full bg-black/65 px-2 py-0.5 text-[12px] font-medium leading-4 text-white/90">
      <span className={cn("size-1.5 rounded-full", STATE_DOT[state], live && "animate-pulse motion-reduce:animate-none")} />{t(STATE_LABEL[state])}
    </span>
    {activity && live && <span dir="auto" className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/85 via-black/55 to-transparent px-2.5 pb-1.5 pt-6 text-start text-[12px] leading-4 text-white/90">{activity}</span>}
  </span>;
}
