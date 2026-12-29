import { useState } from "react";
import { t } from "@/lib/i18n";
import { routineRunText, routineRunTime } from "@/lib/routine-display";
import { isCountedSkip, type Routine, type RoutineRun } from "@/lib/routines";
import { scheduleLabel } from "@/lib/schedule-label";
import { MandateLine } from "../../mandate/MandateDialog";
import { RecentRunRow } from "../../routines/RecentRunRow";
import { ReadingCard } from "../open/ReadingCard";

const SHOWN = 20;
const textOf = (run: RoutineRun): string => (["attention", "error", "output"] as const).filter((field) => run[field]).map((field) => routineRunText(run, field)).join("\n\n");

/** A routine, to be read whole: when, what it is told to do, what it may do by itself, and how its runs went. */
export function RoutineCard({ routine, runs, onEdit, onLogs, onClose }: { routine: Routine; runs: readonly RoutineRun[]; onEdit?: () => void; onLogs: () => void; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const own = runs.filter((run) => run.routineId === routine.id && !isCountedSkip(run)).toSorted((one, other) => routineRunTime(other) - routineRunTime(one));
  return <ReadingCard title={routine.name} onEdit={onEdit} onClose={onClose} note={<><p>{scheduleLabel(routine.schedule)}</p><MandateLine id={routine.id} name={routine.name} /></>}>
    <p dir="auto" className="whitespace-pre-wrap break-words">{routine.prompt}</p>
    <h4 className="mt-4 text-[12px] font-semibold text-ink-secondary">{t("studio.routines.runs")}</h4>
    {own.length ? <ul className="-mx-2 mt-1">{own.slice(0, SHOWN).map((run) => <li key={run.id} data-routine-run={run.id}>
      <RecentRunRow run={run} current={open === run.id} onOpen={() => setOpen((now) => (now === run.id ? null : run.id))} />
      {open === run.id && <p dir="auto" className="whitespace-pre-wrap break-words px-2 pb-2 pt-1 text-[12px] leading-[18px] text-ink-secondary">{textOf(run) || t("routines.latestRun", { status: t(`routines.status.${run.status}`) })}</p>}
    </li>)}</ul> : <p className="mt-1 text-ink-secondary">{t("studio.routines.noRuns")}</p>}
    {own.length > 0 && <button type="button" className="ui-button ui-button-sm mt-2" onClick={onLogs}>{t("studio.routines.allRuns")}</button>}
  </ReadingCard>;
}
