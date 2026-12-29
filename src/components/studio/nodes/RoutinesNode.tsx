import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarClock, Plus } from "lucide-react";
import { t } from "@/lib/i18n";
import { latestRoutineRun, routineFinished, routineHeldNote, routineNextLabel, routineRunLabel, routineScheduleState } from "@/lib/routine-display";
import type { Routine } from "@/lib/routines";
import { scheduleLabel } from "@/lib/schedule-label";
import { useCan } from "@/lib/use-permission";
import { useReloadRoutines } from "@/state/reload-routines";
import type { Bot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useRoutinesFailure } from "../../bot-panel/Routines";
import { LoadFailed, Loading } from "../../LoadFailed";
import { RoutineEditor } from "../../RoutinesPage";
import { FieldNotice } from "../open/FieldNotice";
import { InlinePreview } from "../open/InlinePreview";
import { NodeRow } from "../open/NodeRow";
import { useNodeBot, type NodeBody } from "./body";
import { RoutineCard } from "./RoutineCard";
import { useRoutineSwitch } from "./use-routine-switch";

/** A routine as this person is sent it: somebody else's may come without its words. */
type Shown = Routine & { contentHidden?: true; authorName?: string };

/** What a bot does by itself on a schedule. */
export function RoutinesNode(props: NodeBody) {
  const bot = useNodeBot(props.bot);
  return bot ? <Routines key={bot.id} {...props} own={bot} /> : <p className="p-3 text-[13px] text-ink-secondary">{t("studio.field.gone")}</p>;
}

function Routines({ hold, own: bot }: NodeBody & { own: Bot }) {
  const { routines, runs, config, loadState } = useStoreSelector((state) => ({ routines: state.routines, runs: state.routineRuns, config: state.config, loadState: state.routinesLoadState }), sameFields);
  const dispatch = useStoreDispatch(), failure = useRoutinesFailure(), again = useReloadRoutines(), makes = useCan("routines.create") !== false;
  const { asked, said, busy, flip, apply, cancel, dismiss } = useRoutineSwitch({ hold });
  const [reading, setReading] = useState<string | null>(null), [editing, setEditing] = useState<Routine | "new" | null>(null);
  const own = useMemo(() => (routines as Shown[]).filter(({ botId }) => botId === bot.id).toSorted((one, other) => Number(other.enabled) - Number(one.enabled) || one.name.localeCompare(other.name)), [routines, bot.id]);
  const held = config?.heldBots?.includes(bot.id) ?? false, paused = !held && (config?.pausedBots?.includes(bot.id) ?? false), read = own.find(({ id, contentHidden }) => id === reading && !contentHidden);

  const rowOf = (routine: Shown) => {
    const { id, name, enabled } = routine, latest = latestRoutineRun(id, runs), over = routineFinished(routine), next = over ? routineScheduleState(routine) : routineNextLabel(routine);
    const troubles = [
      ...(routine.failureStreak ? [t("routines.failureStreak", { count: routine.failureStreak })] : []), ...(routine.noStartStreak ? [t("routines.noStartStreak", { count: routine.noStartStreak })] : []),
      ...(routine.warning ? [routine.warning] : []), ...(enabled && held ? [t("routines.botHeld")] : []), ...(enabled && paused ? [t("routines.botPausedRuns")] : []),
    ];
    const about = [scheduleLabel(routine.schedule), next, ...(latest ? [t("routines.latestRun", { status: routineRunLabel(latest) })] : []), ...(routine.authorName ? [t("studio.routines.by", { name: routine.authorName })] : [])];
    const heldNote = routineHeldNote(routine), told = said?.id === id ? said : null;
    return <NodeRow key={id} data-studio-row={id} name={name} out={!enabled} onOpen={routine.contentHidden ? undefined : () => setReading(id)}
      note={<>{about.join(" · ")}{heldNote && <span className="mt-0.5 block">{heldNote}</span>}{troubles.map((one) => <span key={one} className="mt-0.5 block text-warning">{one}</span>)}</>}
      toggle={makes && !over ? { on: enabled, busy: busy === id, label: t("routines.toggle", { name }), onClick: () => flip(routine) } : undefined}
      below={asked?.routine.id === id ? <InlinePreview title={t("studio.routines.onAsk", { name })} preview={asked.preview} sending={busy === id} onApply={apply} onCancel={cancel} />
        : told && <FieldNotice key={told.key} text={told.text} failed={told.failed} onUndo={told.undo} onDone={dismiss} />} />;
  };

  return <>
    {failure && <LoadFailed text={t(failure === "unreadable" ? "routines.unreadable" : "routines.loadError")} onRetry={again} className="border-b border-hairline p-3" />}
    <ul className="divide-y divide-hairline">{own.map(rowOf)}</ul>
    {!own.length && !failure && (loadState === "loading" ? <Loading className="p-3" /> : <p className="p-3 text-[13px] text-ink-secondary">{t("studio.routines.none")}</p>)}
    <div className="flex flex-wrap gap-2 border-t border-hairline p-3">
      {makes && <button type="button" className="ui-button ui-button-sm" onClick={() => setEditing("new")}><Plus size={14} aria-hidden />{t("routines.newRoutine")}</button>}
      <button type="button" className="ui-button ui-button-sm" onClick={() => dispatch({ type: "showRoutines", section: "schedule", view: "calendar", botId: bot.id })}><CalendarClock size={14} aria-hidden />{t("studio.routines.calendar")}</button>
    </div>
    {read && <RoutineCard key={read.id} routine={read} runs={runs} onEdit={makes ? () => setEditing(read) : undefined} onClose={() => setReading((now) => (now === read.id ? null : now))}
      onLogs={() => dispatch({ type: "showRoutines", section: "logs", botId: bot.id, routineId: read.id })} />}
    {/* Out of the map, which is moved and scaled: the editor covers the screen. */}
    {editing && createPortal(<RoutineEditor routine={editing === "new" ? undefined : editing} bots={[bot]} lockedBotId={bot.id} onClose={() => setEditing(null)} />, document.body)}
  </>;
}
